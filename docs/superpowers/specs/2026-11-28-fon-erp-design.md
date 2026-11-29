# ERP คุณฝน — Design Spec

Date: 2026-11-28 · Customer: คุณฝน (repeat customer) · Builder: Ethermorph
Visual reference: mockup canvas https://claude.ai/artifact/AoL5gB3RfAcMguTAyLcyom (10 pages incl. Login), design system "Ethermorph Retail" https://claude.ai/artifact/D1csiYocv7mJtWsAud6vjZ (`rt-*` classes).

## 1. What it is

A Thai-language web app on Google Apps Script + one Google Sheet. It runs the books, stock, pricing, sales and expenses of **two entities** that share the app:

| Code | Entity | Sells to | Price model |
|---|---|---|---|
| `CO` | บริษัท (the company) | retail customers, and คุณฝน | Retail: tiered price per product and unit (same tiers as FON, no Sale agent), no commission. Sale to คุณฝน: "ขาย K.Fon" price. |
| `FON` | คุณฝน (private) | her customers, through Sale agents | Tiered price per Sale agent (falls back to the Sale group), per product, per unit. Admin commission. |

Books are separate: each entity has its own stock, purchases, sales, expenses and reports.

Volume: hundreds of SKUs, 5–10 orders per day.

## 2. Roles

| Role | Sees | Can |
|---|---|---|
| `super` (คุณฝน) | both entities, all costs | everything, including Setting and prices |
| `company` (Company admin) | `CO` only, including CO costs | everything on the CO side, including CO prices |
| `staff` | `FON` sales and stock, no cost fields anywhere | create and deliver sales, enter expenses, record payments. Cannot set prices or see cost. |

Each staff user has a `CompanyAccess` toggle. When it is on, they can also see and key CO retail sales and CO stock, still without cost.

The server enforces every rule. Cost fields (cost prices, lot cost, ขาย K.Fon, profit) are removed from every response sent to a `staff` session.

### 2.1 Login
- A full-page login screen (no sidebar): username, password with a show toggle, "จำฉันไว้ในเครื่องนี้", and the button "เข้าสู่ระบบ". Mockup: board "Login".
- A wrong username or password shows one message ("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"), never which part was wrong. After 5 failures in a row the username is locked for 15 minutes; the message shows the attempts left.
- Session token in `CacheService` (8 hours; 30 days with "จำฉัน"), stored in the browser's `localStorage`. Logout from the user menu clears it.
- "เปลี่ยนรหัสผ่าน" is in the user menu (old + new + confirm, min 8 characters). There is no self-service reset: the Super admin sets a temporary password in Setting → ผู้ใช้, and the user must change it at the next login.
- A disabled user cannot log in, and their open sessions stop working.

## 3. Products and units

- Product table: `Cate | Brand | Product group | SKU | Product name`, plus `BottlesPerBox` (a fixed integer ≥ 1) and **Stock owner** (`CO` or `FON`). Company and private stock carry different products, so each product belongs to exactly one stock owner.
- There are two units, `box` and `bottle`. All stock is stored in **bottles**; 1 box = `BottlesPerBox` bottles. Quantities are displayed as "12 กล่อง 3 ขวด".
- Prices and commission are set separately for box and for bottle.

## 4. Stock (FIFO)

- Each receipt creates a **lot**: auto number `LOT-YYMM-NNN`, entity, SKU, received date, source document, bottles in, bottles left, cost per bottle, expiry date (a remark only; it does not change FIFO order).
- Stock goes out oldest lot first (received date, then lot number).
- Stock is **allocated (reserved) when the bill is created**. Each line has a delivery date (defaults to the document date). A line stays "reserved" until it is marked delivered. Available stock = Σ bottles left. Reserved stock = allocated on lines not yet delivered.
- A stock movement ledger records every change: `PO_IN`, `SALE_ALLOC`, `CANCEL_RETURN`, `ADJ_IN`, `ADJ_OUT`.
- Stock-adjust page: each adjustment has a reason type **นับจริง / ของเสีย / อื่นๆ** (+ note) and gets an `ADJ-` number.
  - นับจริง: the user enters the **counted** quantity; the server computes the difference against the bottles left and books it as + or −.
  - ของเสีย: the user enters the quantity to remove (−).
  - อื่นๆ: + or − with a note.
  - + creates a new lot (cost defaults to the latest lot cost); − takes stock out by FIFO.
- Stock page tabs: **Company stock**, **Private stock**, **Reserved stock**. The product table sits on this page.

## 5. Pricing

### 5.1 CO side
For each product and unit: `ราคาทุน` (standard cost, for reference), `ขายปลีก` (retail, **tiered** 1/3/5/10/15/20; tier quantity is counted as in 5.2), `ขาย K.Fon` (the price the company sells to คุณฝน).
*(Changed 2026-11-28: CO retail was one fixed price; it is now tiered.)*
`ขาย K.Fon` **is** คุณฝน's "ราคาทุน จากบริษัท". It is stored once and shown in both places.

### 5.2 FON side
- Cost: `จากบริษัท` (= CO ขาย K.Fon) and `จากผู้ขายอื่น` (her own reference cost for goods bought from other vendors).
- Sale price: rows keyed by **scope** (`G:<SaleGroupID>` or `A:<SaleAgentID>`), SKU and unit, with **tier columns 1, 3, 5, 10, 15, 20** (meaning "1+", "3+" … "20+").
- **Per-cell fallback**: the effective row for an agent takes each tier cell from the agent's row; where that cell is empty, it uses the agent's Sale group row.
- **Tier quantity** = the total quantity in the same order of lines with the same **Product group and same unit**. Box and bottle are counted separately.
- Price used = the effective row's cell for the largest tier ≤ tier quantity that has a value. If no cell ≤ tier quantity has a value, the order cannot be saved, and the message names the SKU and unit.
- PriceList page: radio `บริษัท | K.Fon`; price types `ราคาทุน / ราคาขาย / ค่าคอมแอดมิน`; Sale Group list (+), Sale Agent list (+, first row is the group's base price); box/bottle toggle; "คัดลอกจาก Sale อื่น"; inherited cells show the fallback value as a grey placeholder.

### 5.3 Admin commission (FON only)
- Set per **Product group** and unit, as a step table on the same tiers (1/3/5/10/15/20). Each cell is baht **per unit**.
- For each (product group, unit) in the order: tier quantity is counted as in 5.2; commission = cell for the largest tier ≤ quantity × quantity. A missing table gives 0.
- Commission goes to the user who created the order. It is written to a commission ledger. Cancelling the order writes the same amount as a **negative** row.
- Paying commission is entered as an Expense (category "ค่าคอม").

## 6. Sales

### 6.1 FON sale — `SO-YYYYMM-NNNN` (flow ก)
- Header: date, customer, Sale agent (which sets the Sale group; pre-filled from the customer's default Sale, see 9), created by (admin), discount in baht at the end of the bill, VAT note.
- **Payment**: วิธีชำระ `โอน / เงินสด / เครดิต / อื่นๆ (ระบุ)` (อื่นๆ needs a note) and a "ชำระแล้ว" toggle. When "ชำระแล้ว" is on, saving the bill also records one payment for the net total (6.3). เครดิต leaves it unpaid. The list shows the status ชำระแล้ว / ค้างชำระ / ชำระบางส่วน.
- **New customer**: if the customer is not in the list, the user turns on "ลูกค้าใหม่" and fills in type, phone, document name, tax ID and address in the bill details. The customer is created in ลูกค้า when the bill is saved.
- The create form (a modal) has three sections: **รายละเอียดบิล**, **รายการ**, **สรุป**.
  - **รายละเอียดบิล** holds the header fields.
  - **สรุป** holds subtotal, discount, net, the VAT split, commission, and the stock and CS notes.
- Line columns: `รายการยา | หน่วย | ราคาต่อหน่วย | จำนวน | จำนวนเงินรวม | วันที่จัดส่ง | รายการยืม? | หมายเหตุ`, and a **"+ เพิ่มรายการ"** button.
  - รายการยา is a **search box over the PriceList** (SKU or name).
    - Under the name the line shows SKU, Product group and **Stock owner**. Stock owner is **display only**: it comes from the product and decides which stock the line is cut from.
    - Unit, price and Stock owner fill in when a product is picked. The price is resolved by the server per 5.2, and staff cannot change it.
  - รายการยืม?: the toggle **"ยืมยาจากคลินิก"**; when it is on, a clinic is picked from the clinic list.
  - หมายเหตุ: free text.
  - **Item not in the PriceList**: the user types the name and chooses "กรอกเอง". Sale price and cost per unit are then both required. It cuts no stock and earns no tier or commission (the former "รายการอื่นๆ").
- On save:
  - Source `CO` lines are allocated from **company** lots by FIFO. One **auto document** `CS-YYYYMM-NNNN` (same running number as the SO) is created: บริษัท → คุณฝน, at ขาย K.Fon prices.
  - Source `FON` lines are allocated from คุณฝน's private lots by FIFO.
  - FON cost for each line: `CO` source = ขาย K.Fon × qty; `FON` source = Σ allocated lot cost; รายการอื่นๆ = cost entered.
  - Commission rows are written.
- **Cancel** is only for the whole bill. It returns every allocation to its original lot (`CANCEL_RETURN`), cancels the CS document, and writes negative commission. Status becomes `CANCELLED`. Cancel is allowed after delivery (the goods come back).
- **ออเดอร์รอส่ง**: a "รอส่ง" tab on the Sell page lists every undelivered line (not cancelled, not clinic-borrow) across bills, sorted by delivery date, with overdue lines highlighted. Each row has "ส่งแล้ว", which marks that one line delivered; a bill is delivered when all of its lines are.
- **Clinic-borrow lines**: the goods were borrowed from a clinic to serve the customer. The line stays reserved until **"คืนแล้ว"** is pressed in the clinic report. That marks it delivered (the stock goes to the clinic) and records the return date.

### 6.2 CO retail sale — `CO-YYYYMM-NNNN`
Customer and product lines at the **tiered retail price** (5.1), using the same line form as 6.1. Company lots by FIFO, discount in baht, no Sale agent, no commission. Delivery and cancel work as in 6.1.

### 6.3 Payments
Record payments against SO, CO, CS and PO documents (date, amount, method, note). The outstanding amount is total − Σ payments. "ค้างจ่ายบริษัท" (FON owes CO) = outstanding on CS documents.

## 7. Purchase — `PO-YYYYMM-NNNN`
The form (a modal) has three sections:
- **รายละเอียดบิล**: entity, vendor, open date, receive date, vendor invoice no., a "รวม VAT" flag (recorded only), payment status, note.
- **รายการ**: one table row per product (SKU, unit, qty, unit cost, amount, expiry remark).
- **สรุป**: total, VAT split, payment.

The PO has two statuses: **เปิดบิล** (saved, not in stock) and **รับเข้า**. "ยืนยันรับเข้าสต๊อก" receives every line at once and creates one lot per line (cost per bottle = unit cost ÷ bottles per unit), dated the receive date. Payment status comes from 6.3.

## 8. Expenses — `EX-YYYYMM-NNNN`
The form (a modal) has two sections:
- **รายละเอียด**: date, owner of the expense (คุณฝน / บริษัท), payment method, optional sales-document reference.
- **รายการ**: one or more rows of category (the user can add categories), description, amount, note, with a total.

Seeded categories include ค่าส่ง and ค่าคอม (commission paid out, see 5.3). One EX number covers the whole document. There is no splitting between entities and no receipt attachment.

## 9. Customers
Type, Sale group and default Sale agent (FON; the agent pre-fills new bills and can be changed per bill), document name, address, tax ID, phone. The customer list can be filtered by Sale group and by Sale agent. The detail view shows this year's purchases, order count, average order and outstanding balance, plus the order history.

## 10. Documents
Printable A4 documents (browser print → PDF) for SO, CO, CS and PO. **Company letterhead only**. VAT is recorded only: the document shows the total "รวม VAT 7% แล้ว" and the 7/107 split.

## 11. Reports and Dashboard
- **Dashboard**:
  - A toggle selects `บริษัท | K.Fon | ทั้งหมด`, plus a period picker. "ทั้งหมด" leaves out CS documents (company → คุณฝน) so sales are not counted twice.
  - Stat cards: รายได้, ต้นทุน, กำไร (with % margin), จำนวนลูกค้า, ค่าใช้จ่าย, กำไรสุทธิ.
  - Charts (layout per the customer's wireframe):
    1. Combo, full width: รายได้ and ต้นทุน as bars on the left axis (baht), **%กำไร** (profit ÷ revenue) as a line on the right axis (%), **per day**.
    2. Combo, 2/3 width: รายได้ and (ต้นทุน + ค่าใช้จ่าย) as bars on the left axis (baht), **%กำไรสุทธิ** as a line on the right axis (%), **per month** (6 months).
    3. Donut, 1/3 width: expense share by category.
  - Table: **Top 20 products by revenue** (`รายการ | จำนวน | ยอดขาย`).
  - Company admin sees only `บริษัท`. Staff do not see the Dashboard, since every card contains cost or profit.
- **Reports**, each filtered by date range and entity, each exportable to CSV (Excel) and printable:
  - Sales by document / customer / product / Sale agent.
  - Profit = sales − cost − expenses.
  - Commission per admin, including the negative rows from cancelled bills (shown in red, netted in the total).
  - Payables.
  - Stock value.
  - Clinic borrow and return.
- A Company admin sees only CO reports. Staff see no report that contains cost.

## 12. Setting
- Business info for the letterhead (name, address, tax ID, phone, logo).
- Users and roles, with the CompanyAccess toggle.
- Sale groups and agents, vendors, clinics, expense categories, and Cate / Brand / Product group.
- สำรองข้อมูล (backup): root folder, status and on/off switch (see 12a).
- Document number format: the **prefix** of each document type (SO, CO, CS, PO, EX, ADJ) can be edited; the pattern stays `PREFIX-YYYYMM-NNNN`. Lot numbers stay `LOT-YYMM-NNN`. A changed prefix applies to new documents only.

## 12a. Backup
- **Root folder**: Settings key `ROOT_FOLDER_ID`. The starting value is Ethermorph's dev folder `1mA9WeRRSgS3FclG6ryWybBq1TiZcVjGb`. Backups go into a `Backup` subfolder of the root, created when missing.
- **Daily copy**: a time-driven trigger runs once a day at 02:00 (Bangkok). It copies the whole database spreadsheet as `ERP คุณฝน backup YYYY-MM-DD HHmm`. It keeps the newest **30** copies and moves older ones to Drive trash (recoverable for 30 days).
- The copy waits for the script lock, so it never catches a half-written bill.
- **Setting card "สำรองข้อมูล"** (super only): root folder (paste an ID or a Drive link), last backup time and result, number of copies kept, the switch "backup อัตโนมัติ" and the button "สำรองตอนนี้". Saving a folder checks that the script can open it and create the subfolder.
- **Failure**: the card shows the error, and Apps Script emails its standard trigger-failure notice to the account that turned the trigger on.
- **Restore** is manual and not in the app: open a backup copy, then either copy sheets back or point the Script Property `SPREADSHEET_ID` at the copy.
- **Handover**: when the project is finished, the customer runs the script under their own Google account. They authorize it once in the editor, set their own root folder on the Setting page, and turn on "backup อัตโนมัติ". A trigger runs as the account that created it, so backups then land in the customer's Drive. Ethermorph turns its own trigger off at handover.

## 13. Layout
Dashboard and PriceList are full pages. Every other menu page shows a list. Create, edit, detail and confirm actions on those pages open in a modal on top of the list.

## 13a. Non-functional
- Every write that numbers documents or touches lots runs inside `LockService.getScriptLock()`.
- Time zone `Asia/Bangkok`. Document numbers restart at 0001 each calendar month (Bangkok time).
- Master data is cached in CacheService and invalidated on write.
- The web app runs as the deploying user (`USER_DEPLOYING`) with access `ANYONE_ANONYMOUS`, and uses its own login (username + salted SHA-256, as in ARICH).

## 14. Decisions confirmed with คุณฝน (2026-11-29)
1. Stock source per line: each product has one stock owner, and the line shows it without a choice.
2. Commission tiers reuse the price tiers 1/3/5/10/15/20.
3. Sale price fallback is per cell: an empty cell in the agent's row uses the Sale group's cell.
4. A clinic-borrow line leaves stock when "คืนแล้ว" is pressed, not when the bill is created.
