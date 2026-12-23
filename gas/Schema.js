// Pure: one entry per sheet, header order = column order. Columns are only ever appended.
var SCHEMA = {
  Users: ['UserID','Name','Username','PasswordHash','PasswordSalt','Role','CompanyAccess','MustChangePwd','FailCount','LockedUntil','Active','NoCommission','LineID','LineNotify'],
  Settings: ['Key','Value'],
  Counters: ['Key','LastSeq'],
  Categories: ['ID','Name','Active'],
  Brands: ['ID','Name','Active'],
  ProductGroups: ['ID','Name','Active'],
  ExpenseCategories: ['ID','Name','Active'],
  Products: ['SKU','Name','CategoryID','BrandID','GroupID','BottlesPerBox','StockOwner','Active','MinStock','BigUnit','SmallUnit'],
  Vendors: ['VendorID','Name','Phone','Active'],
  Customers: ['CustomerID','Type','Name','DocName','Address','TaxID','Phone','SaleGroupID','AgentID','Active'],
  Clinics: ['ClinicID','Name','Active'],
  SaleGroups: ['GroupID','Name'],
  SaleAgents: ['AgentID','Name','GroupID','Active'],
  CoPrices: ['SKU','Unit','StdCost','KFon','R1','R3','R5','R10','R15','R20','R_7','R_8','R_9','R_10'],
  FonCosts: ['SKU','Unit','OtherCost'],
  FonPrices: ['Scope','SKU','Unit','T1','T3','T5','T10','T15','T20','T_7','T_8','T_9','T_10'],
  CommissionRates: ['GroupID','Unit','T1','T3','T5','T10','T15','T20','T_7','T_8','T_9','T_10'],
  // tier slots are positional: T1..T20 then T_7..T_10 hold tiers 1..10 of the group's list in PriceTiers (R* likewise)
  PriceTiers: ['GroupID','Mins','Unit'],   // Unit blank = one list for both units; box / bottle = that unit's own list
  PO: ['DocNo','Entity','VendorID','VendorBillNo','Date','ReceivedDate','VatIncluded','Total','Status','Note','CreatedBy'],
  POLines: ['DocNo','LineNo','SKU','Unit','Qty','UnitCost','Expiry','LotID','QtyRecv'],
  Lots: ['LotID','Entity','SKU','ReceivedDate','SourceDoc','BottlesIn','BottlesLeft','CostPerBottle','Expiry','WhID'],   // WhID blank = main warehouse (Warehouse.DEFAULT)
  StockMoves: ['MoveID','Date','Entity','SKU','LotID','Bottles','Type','RefDoc'],
  Adjustments: ['DocNo','Date','Entity','SKU','ReasonType','CountedBottles','Bottles','Note','By','WhID'],
  Sales: ['DocNo','Type','Entity','Date','CustomerID','AgentID','GroupID','CreatedBy','Subtotal','Discount','Total','CostTotal','PayMethod','PayNote','Status','LinkedDoc','Note','ShippingFee'],
  SaleLines: ['DocNo','LineNo','Kind','SKU','Unit','Description','Qty','UnitPrice','Amount','UnitCost','CostTotal','Source','DeliveryDate','DeliveredAt','Note','ClinicBorrow','ClinicID','ReturnedAt','AllocJSON','WhID'],
  Commissions: ['Date','DocNo','UserID','GroupID','Unit','Qty','PerUnit','Amount'],
  Payments: ['PayID','DocNo','Date','Amount','Method','Note','By'],
  Expenses: ['DocNo','Date','Entity','PayMethod','RefDoc','Total','By'],
  ExpenseLines: ['DocNo','LineNo','CategoryID','Description','Amount','Note'],
  // shipping choices for bills (Setting → ค่าขนส่ง); Price blank = amount typed in on the bill
  ShippingRates: ['ID','Name','Price','Active'],
  // sub-warehouses of คุณฝน's stock (Setting → คลังย่อย); WH-01 is the main warehouse
  Warehouses: ['ID','Name','Active'],
  Transfers: ['DocNo','Date','Entity','SKU','FromWh','ToWh','Bottles','Note','By']
};
if (typeof module !== 'undefined') module.exports = SCHEMA;
