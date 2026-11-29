// Mockup order shared by the pricing and commission tests.
const products = {'BX-001':{GroupID:'A'}, 'BZ-014':{GroupID:'A'}, 'BY-203':{GroupID:'B'}};
const agentRows = {'BX-001|box':[1800,1720,1650,1600,1560,1520]};
const groupRows = {'BZ-014|box':[1740,1660,1590,1540,1500,1460], 'BY-203|bottle':[450,420,null,null,null,null], 'BX-001|box':[1900,1800,1700,1650,1600,1550]};
const lines = [
  {kind:'product', SKU:'BX-001', Unit:'box', Qty:3},
  {kind:'product', SKU:'BZ-014', Unit:'box', Qty:2},
  {kind:'product', SKU:'BY-203', Unit:'bottle', Qty:4},
  {kind:'other', Description:'ค่าส่งด่วน', Qty:1, UnitPrice:300, UnitCost:120}];
module.exports = { products, agentRows, groupRows, lines };
