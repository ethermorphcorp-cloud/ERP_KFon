const CONFIG = {
  SPREADSHEET_ID: '1HOwWmg6DIz2PBEPprDiF5WLPlyfyqGk8e2pXR2IWRp8',
};

function getDb() {
  return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
}

// Run once from the editor to authorize and confirm the sheet link.
function checkSetup() {
  Logger.log('Connected to: ' + getDb().getName());
}
