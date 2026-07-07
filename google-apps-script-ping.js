const RENDER_URL = 'https://YOUR-RENDER-SERVICE.onrender.com/health';

function pingRender() {
  const startedAt = new Date();

  try {
    const response = UrlFetchApp.fetch(RENDER_URL, {
      method: 'get',
      muteHttpExceptions: true,
      followRedirects: true
    });

    Logger.log(
      '[%s] %s %s',
      startedAt.toISOString(),
      response.getResponseCode(),
      response.getContentText()
    );
  } catch (error) {
    Logger.log('[%s] ERROR %s', startedAt.toISOString(), error);
  }
}

function createPingTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'pingRender')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));

  ScriptApp.newTrigger('pingRender')
    .timeBased()
    .everyMinutes(5)
    .create();
}
