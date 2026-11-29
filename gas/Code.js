function doGet() {
  return HtmlService.createTemplateFromFile('index').evaluate()
    .setTitle('ERP คุณฝน')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Inlines another HTML file. A page that is not built yet renders as nothing. */
function include_(name) {
  try {
    return HtmlService.createHtmlOutputFromFile(name).getContent();
  } catch (e) {
    return '';
  }
}
