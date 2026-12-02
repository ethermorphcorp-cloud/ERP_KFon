# Performance Audit — ERP คุณฝน (Google Apps Script web app)

วันที่: 2026-12-02 · branch `feat/fon-erp` (commit 09f7e0e)

## 1. สรุปสำหรับผู้บริหาร

แอปนี้ออกแบบเรื่องความเร็วไว้ดีแล้วหลายชั้น: cache ข้อมูล master ใน localStorage, cache ฝั่ง client แบบ stale-while-revalidate (`swr`), cache ฝั่ง server (`cachedRead_` + `DATA_VER`), cache อ่าน sheet ต่อ request และโหลด Chart.js เฉพาะตอนเปิด Dashboard

ความช้าที่ผู้ใช้จะรู้สึกมาจากเรื่องเหล่านี้เป็นหลัก ไม่ใช่ Core Web Vitals:

1. **การเปิดแอปทุกครั้งต้องรอ server 2 รอบต่อกัน** (`getCurrentUser` เสร็จก่อน แล้วจึงเริ่มโหลดข้อมูลหน้า) แต่ละรอบของ `google.script.run` มักใช้เวลาราว 1 วินาทีขึ้นไป
2. **การบันทึกเขียน sheet ทีละแถว** (`writeRows_`, `deleteWhere_`) ทำให้จำนวน API call เพิ่มตามจำนวนรายการ เช่นปุ่ม "ส่งครบทั้งบิล" 10 รายการ = 10 call
3. **ตารางที่โตเรื่อยๆ ถูกอ่านทั้ง sheet ทุกครั้ง** (`SaleLines`, `StockMoves`) วันนี้ยังเร็ว แต่ที่ 5–10 บิล/วัน `SaleLines` จะโตราว 10k แถว/ปี และหน้า Sell, Dashboard, Report จะช้าลงเรื่อยๆ
4. **ผลลัพธ์ใหญ่เกิน 100 KB จะไม่ถูก cache ฝั่ง server** และ `getReport` ส่งข้อมูลซ้ำสองชุด (แถว + CSV) ทำให้ชนเพดานนี้เร็วขึ้น

แก้ข้อ 1 และ 2 ได้เร็ว ความเสี่ยงต่ำ ข้อ 3 ควรวางแผนไว้ก่อนข้อมูลจริงครบ 1 ปี

## 2. วิธีการ

- **ทำแล้ว:** อ่านโค้ด (static review) ทั้ง `gas/*.js` และ `gas/*.html`: path ตอน boot, ชั้น API ฝั่ง client, การอ่าน/เขียน sheet ฝั่ง server, การใช้ cache และวัดขนาด HTML ที่ `doGet` ส่งออกไป
- **ยังไม่ได้ทำ (ช่องว่างข้อมูล):** ไม่มี URL ของ web app ที่ deploy แล้ว ไม่มีบัญชีทดสอบ และไม่มีข้อมูล RUM ในเซสชันนี้ จึง**ยังไม่มีตัวเลข LCP / INP / CLS / TTFB หรือเวลาที่ server ใช้จริง** เวลาที่ประมาณในรายงานนี้มาจากพฤติกรรมทั่วไปของ Apps Script ไม่ใช่การวัดแอปนี้ ข้อ 9 มีวิธีเก็บ baseline

ข้อจำกัดของ Apps Script ที่มีผลต่อการตีความ: หน้าเว็บถูก serve ผ่าน iframe sandbox ของ `googleusercontent.com` ทำให้ TTFB ของ `doGet` มี overhead ของ Google ที่เราคุมไม่ได้ (มักอยู่ราว 1–3 วินาที) และ Lighthouse วัดได้แค่บางส่วน

## 3. สภาพปัจจุบัน (ที่วัดได้)

| รายการ | ค่า |
|---|---|
| HTML ที่ `doGet` inline ทั้งหมด (index + Css + App + 9 Page) | 388 KB ดิบ / **92 KB gzip** |
| `<script>` blocks ที่ parse ตอน boot | 13 (JS ของทุกหน้าโหลดตั้งแต่แรก) |
| Third-party ตอน boot | Google Fonts (`@import` ใน CSS) เท่านั้น Chart.js โหลดทีหลังพร้อม SRI ✅ |
| Server round trip ก่อนเห็นข้อมูลหน้าแรก (reload ที่มี token) | **2 รอบต่อกัน** + 1 รอบ background (`getMaster`) |
| Cache ฝั่ง server | TTL 10 นาที, ล้างทั้งหมดทุกครั้งที่มีการเขียน (`DATA_VER`), เพดาน 100 KB ต่อ key |

ขนาด bundle ยังอยู่ในเกณฑ์รับได้สำหรับแอปภายในองค์กร จึงไม่ใช่ปัญหาหลัก

## 4. ปัญหาสำคัญ (Critical)

### C1 · Boot รอ server 2 รอบต่อกัน
[App.html:547](gas/App.html:547) เรียก `getCurrentUser` ให้เสร็จก่อนจึงค่อย `enterApp` → `go(page)` → `swr(...)` ส่วน `ReadCache` อยู่ในหน่วยความจำจึงว่างทุกครั้งที่ reload ผู้ใช้เลยเห็น spinner เท่ากับเวลาของสองรอบรวมกันทุกครั้งที่เปิดแอป

**แก้:** เก็บ `user` ไว้ใน localStorage คู่กับ token แล้ว `enterApp` ทันทีถ้ามี จากนั้นเรียก `getCurrentUser` คู่ขนานเพื่อยืนยันตัวตน server ตรวจ token ทุก call อยู่แล้ว (`requireAuth_`) และ `api()` จะเด้งไปหน้า login เมื่อเจอ `AUTH:` ความปลอดภัยจึงไม่ลดลง
**ผลที่คาด:** ลดเวลาเปิดแอปลงประมาณหนึ่ง round trip (ราว 1 วินาทีขึ้นไป ยังไม่ได้วัด) · งาน: S

### C2 · เขียน/ลบ sheet ทีละแถว
- [Db.js:90](gas/Db.js:90) `writeRows_` เรียก `setValues` ทีละแถว ถูกใช้ใน `deliverLines` (ส่งครบทั้งบิล), `createSale` (อัปเดต Lots ทุกล็อตที่ตัด), `cancelSale`, `updateSale`, การรับ PO
- [Db.js:109](gas/Db.js:109) `deleteWhere_` เรียก `deleteRow` ทีละแถว ใช้ตอนแก้ PO ([Purchase.js:39](gas/Purchase.js:39)) และ `deleteRow` เป็นหนึ่งใน call ที่ช้าที่สุดของ Sheets
- [Db.js:80](gas/Db.js:80) `appendRows_` ใช้ 3 call ต่อตาราง (`getLastRow` + `setNumberFormats` + `setValues`) การบันทึกบิลหนึ่งใบแตะ 5–7 ตาราง

**แก้:** ใน `writeRows_` ให้เรียงตาม `_row` แล้วรวมแถวที่ติดกันเป็นช่วงเดียว เขียนด้วย `setValues` ครั้งเดียวต่อช่วง (บรรทัดของบิลเดียวกันถูก append พร้อมกันจึงติดกันเกือบเสมอ) ส่วน `deleteWhere_` ให้รวมช่วงที่ติดกันแล้วใช้ `deleteRows(start, count)` จากล่างขึ้นบน
**ผลที่คาด:** "ส่งครบ" 10 รายการเหลือ 1 call แทน 10 · บิลที่ตัดหลายล็อตเร็วขึ้นตามสัดส่วน · ช่วงที่ถือ script lock สั้นลง ผู้ใช้หลายคนชนกันน้อยลง · งาน: S (มี unit test ทดสอบการรวมช่วงเป็น pure function ได้)

### C3 · ตารางที่โตเรื่อยๆ ถูกอ่านทั้ง sheet ทุก request
`getRows_('SaleLines')` อ่าน 19 คอลัมน์ของทุกแถวในประวัติทั้งหมด แม้ต้องการแค่เดือนเดียว เช่น:
- [Sales.js:181](gas/Sales.js:181) `listSalesRaw_` อ่าน SaleLines ทั้งหมดเพียงเพื่อนับจำนวนรายการและรายการรอส่งของบิลเดือนที่เลือก
- [Reports.js:18](gas/Reports.js:18) `docLines_` (Dashboard, รายงาน) และ [Reports.js:132](gas/Reports.js:132) `getProfitDetail`
- [Sales.js:320](gas/Sales.js:320) และ `getStockMovement` อ่าน `StockMoves` ทั้งหมด

นอกจากนี้ [Db.js:73](gas/Db.js:73) `getRows_` clone ทุกแถว (`Object.assign`) ทุกครั้งที่เรียก แม้ผู้เรียกจะแค่อ่าน

ปริมาณที่คาด (spec: 5–10 บิล/วัน): SaleLines ≈ 10k แถว/ปี, StockMoves ≈ 15k แถว/ปี พอครบ 2–3 ปี จะเป็นหลักแสน cell ต่อการอ่านหนึ่งครั้ง และทุกหน้าหลักจะช้าลงตามอายุข้อมูล

**แก้ (เรียงจากง่ายไปยาก):**
1. ให้ `getRows_` รับ option `{ readonly: true }` แล้วคืน array ที่ cache ไว้โดยไม่ clone สำหรับ path ที่อ่านอย่างเดียว (รายงาน, list)
2. เก็บค่าสรุปไว้ในแถว header แทนการนับจาก SaleLines เช่นเพิ่มคอลัมน์ `LineCount` / `PendingCount` ใน `Sales` และอัปเดตตอน create/deliver/cancel ทำให้ `listSales` ไม่ต้องแตะ SaleLines
3. ระยะยาว: ย้ายข้อมูลเก่าไป sheet archive รายปี (เช่น `SaleLines_2026`) แล้วให้รายงานที่ขอช่วงวันที่อ่านเฉพาะปีที่เกี่ยวข้อง

**ผลที่คาด:** ข้อ 1–2 ทำให้หน้า Sell/Dashboard ไม่ช้าลงตามอายุข้อมูล · งาน: ข้อ 1 S, ข้อ 2 M, ข้อ 3 L

## 5. ปัญหารอง (Important)

### I1 · `getReport` ส่งข้อมูลซ้ำสองชุด และชนเพดาน cache 100 KB
[Reports.js:107](gas/Reports.js:107) แนบ `out.csv` (ข้อมูลเดียวกับ `rows` ในรูป CSV) ไปทุกครั้ง แต่ client ใช้เฉพาะตอนกดปุ่ม CSV ([PageReport.html:118](gas/PageReport.html:118)) payload จึงใหญ่ขึ้นราวเท่าตัว ส่งช้าลง และเกิน 100 KB เร็วขึ้น ซึ่งเมื่อเกิน [Db.js:177](gas/Db.js:177) `cachedRead_` จะเงียบและไม่ cache เลย
**แก้:** สร้าง CSV ฝั่ง client จาก `rows` + `headers` (หน้า Stock movement ก็ทำแบบนี้อยู่แล้ว) · งาน: S

### I2 · ผลลัพธ์ใหญ่ไม่ถูก cache โดยไม่มีใครรู้
`listSales` ของเดือนที่มี 200–300 บิล หรือ `getStockMovement` ช่วงยาว อาจเกิน 100 KB และกลับไปอ่าน sheet ทุกครั้ง
**แก้:** แบ่งเก็บเป็นหลาย key (`putAll` เป็นก้อนละ ~90 KB แล้ว `getAll`) หรืออย่างน้อย log เมื่อ cache ไม่สำเร็จ จะได้รู้ว่าเกิดขึ้นจริงแค่ไหน · งาน: S–M

### I3 · ล้าง cache ทั้งระบบทุกครั้งที่มีการเขียน
`withLock_` → `bumpDataVer_()` ทำให้ cache ของทุกหน้า ทุกผู้ใช้ หมดอายุ แม้เป็นแค่การกด "ส่งแล้ว" บรรทัดเดียว ในชั่วโมงที่มีการบันทึกบ่อย cache ฝั่ง server แทบไม่เคย hit
**แก้:** แยก version ตามกลุ่มตาราง (เช่น `VER_SALES`, `VER_STOCK`, `VER_EXPENSE`, `VER_MASTER`) แล้วให้แต่ละ read ผูกกับกลุ่มที่มันอ่าน · งาน: M (ต้องระวังให้แต่ละ read ระบุกลุ่มครบ ไม่งั้นจะได้ข้อมูลเก่า)

### I4 · Google Fonts ผ่าน `@import` บล็อกการ render
[Css.html:2](gas/Css.html:2) `@import` ใน `<style>` ทำให้เบราว์เซอร์ต้องโหลด CSS ของ font ก่อน render ครั้งแรก (รวมหน้า login) และขอน้ำหนัก 300 ที่ไม่มีที่ไหนใช้
**แก้:** ใช้ `<link rel="preconnect">` + `<link rel="stylesheet">` ใน `<head>` ของ `index.html` (แบบที่ `Doc.html` ทำแล้ว) และตัดน้ำหนัก 300 ออก · งาน: S

## 6. ปรับละเอียด (Polish)

- **P1** · [Db.js:34](gas/Db.js:34) `getSheet_` เรียก `getLastColumn()` ทุกตารางทุก request เพื่อตรวจ schema ย้ายการตรวจนี้ไปทำเฉพาะตอน setup หรือตอนเขียนได้ จะประหยัด 1 call ต่อตารางที่อ่าน
- **P2** · [Code.js:31](gas/Code.js:31) `getDocHtml` อ่านตาราง PO ทั้งหมดเพื่อดูว่าเลขเอกสารเป็น PO ไหม ดูจาก prefix ของเลขเอกสารแทนได้
- **P3** · `requireAuth_` ถูกเรียกซ้ำในทุก cached read (front door + raw) ครั้งที่สองเป็น CacheService hit (~10–50 ms) ส่ง `s` เข้า raw ตรงๆ ได้
- **P4** · ช่องค้นหาของ Sell / Purchase / Customer / Stock วาดตารางใหม่ทุกครั้งที่พิมพ์ ตอนนี้ข้อมูลยังเล็กจึงไม่เป็นปัญหา ถ้ารายชื่อลูกค้าเกินหลักพันให้ใส่ debounce 150 ms แบบที่ `PageReport` ใช้
- **P5** · `doGet` inline JS ของทุกหน้า (92 KB gzip) ยังรับได้ ถ้าโตจนเกิน ~150 KB gzip ค่อยพิจารณาโหลด JS ของหน้าที่ไม่ค่อยใช้ (Setting, PriceList) ภายหลังผ่าน `google.script.run`

## 7. ลำดับการแก้ (Roadmap)

| ลำดับ | งาน | ผลกระทบ | แรง | ความเสี่ยง |
|---|---|---|---|---|
| 1 | C1 เปิดแอปแบบ optimistic | สูง (ทุกครั้งที่เปิด) | S | ต่ำ |
| 2 | C2 รวมแถวตอน write/delete | สูง (ทุกการบันทึก) | S | ต่ำ (มี test) |
| 3 | I1 ย้าย CSV ไปทำฝั่ง client | กลาง | S | ต่ำ |
| 4 | I4 font `<link>` | ต่ำ–กลาง (first paint) | S | ต่ำ |
| 5 | C3.1 `getRows_` แบบ readonly | กลาง | S | ต่ำ |
| 6 | I2 cache แบ่ง key / log | กลาง | S–M | ต่ำ |
| 7 | C3.2 ค่าสรุปใน `Sales` | สูงในระยะยาว | M | กลาง (ต้อง backfill) |
| 8 | I3 version แยกกลุ่มตาราง | กลาง | M | กลาง |
| 9 | C3.3 archive รายปี | สูงเมื่อข้อมูล > 2 ปี | L | กลาง |

แนะนำทำทีละข้อและวัดก่อน/หลังตามข้อ 9

## 8. งบประมาณ performance ที่แนะนำ

| ตัวชี้วัด | เป้า |
|---|---|
| เปิดแอป (มี token) จนเห็นข้อมูลหน้าแรก | ≤ 3 วินาที |
| Server time ของ read ที่ cache miss | ≤ 1.5 วินาที |
| Server time ของการบันทึกบิล 10 รายการ | ≤ 3 วินาที |
| Payload ของ read หนึ่งครั้ง | ≤ 90 KB (ให้ cache ได้) |
| HTML จาก `doGet` | ≤ 120 KB gzip |
| INP ในหน้ารายการ (พิมพ์ค้นหา, คลิกแถว) | ≤ 200 ms |

## 9. การวัดผลและติดตาม

ยังไม่มี baseline ควรเก็บก่อนเริ่มแก้:

1. **เวลา server ต่อฟังก์ชัน:** หุ้มฟังก์ชันสาธารณะด้วยตัวจับเวลาเล็กๆ ที่ `console.log(JSON.stringify({fn, ms, cache: 'hit'|'miss', rows}))` แล้วดูใน Apps Script → Executions / Cloud Logging สนใจ `listSales`, `getDashboard`, `getReport`, `createSale`, `deliverLines`
2. **เวลาเปิดแอปฝั่ง client:** ใน `boot()` ใช้ `performance.mark('boot')` และ mark เมื่อหน้าแรก render ข้อมูลเสร็จ แล้ว log ส่วนต่าง หรือเปิด DevTools → Performance บนเครื่องผู้ใช้จริงหนึ่งครั้ง
3. **Cache hit rate:** นับ hit/miss/too-large ใน `cachedRead_` ทำให้เห็น I2 และ I3 เป็นตัวเลข
4. **ทดสอบกับข้อมูลระดับ 1–2 ปี:** ตอนนี้ `SeedGen` สร้างข้อมูล 3 เดือน ลองปรับให้สร้าง 1–2 ปีลงในสำเนา spreadsheet เพื่อดูว่า C3 เริ่มเป็นปัญหาตั้งแต่ปริมาณเท่าไร
5. **ตรวจซ้ำ:** วัดซ้ำทุกครั้งที่ปิดงานแต่ละข้อใน roadmap และทุกไตรมาสเมื่อข้อมูลโตขึ้น
