/**
 * WickCentral Google bridge bootstrap.
 * Deploy this centrally as a web app that executes as the user accessing it.
 * The signed runtime is cached in Script Properties and updated from WickCentral.
 * Do not share edit access or Script Properties with students.
 */
var RUNTIME_CHECK_INTERVAL_MS_ = 5 * 60 * 1000;
var RUNTIME_CHUNK_SIZE_ = 8000;
var SYNC_TRIGGER_SCHEMA_ = '9';
var BRIDGE_RETRY_DELAYS_MS_ = [500, 1500, 3500];
var SYNC_BACKOFF_MS_ = [60000, 120000, 300000, 600000, 900000];

function doGet(e) {
  try {
    var state = String(e.parameter.state || '');
    var mode = String(e.parameter.mode || 'pair');
    if (!/^[A-Za-z0-9_-]{40,80}$/.test(state)) throw new Error('The WickCentral sign-in link is invalid or expired.');
    if (mode !== 'pair' && mode !== 'sync') throw new Error('The WickCentral sync mode is invalid.');
    // Installable triggers cannot display Google's consent screen. Confirm the
    // complete manifest scope set while the user is still in the web app flow.
    ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
    var account = pairingAccount_();
    var paired = post_('pair', {state: state, email: account.email, name: account.name, photoUrl: ''});
    // Reconnecting is also the repair path. Rotate the user-owned trigger even
    // when its metadata looks current because Google can invalidate a trigger
    // before our function starts, leaving no error the bridge can catch.
    installSyncTrigger_(true);
    // Setup and repair are not successful until Classroom data reaches
    // WickCentral. Running the first cycle here lets Google show missing-scope
    // errors while the student is present instead of hiding them in a trigger.
    completeRepairSync_();
    return redirectPage_(paired.callbackUrl);
  } catch (error) {
    return HtmlService.createHtmlOutput('<!doctype html><meta name="viewport" content="width=device-width"><h1>WickCentral could not connect</h1><p>' + escapeHtml_(error.message) + '</p>');
  }
}

function completeRepairSync_() {
  var result = syncWickCentral(true);
  if (result && result.busy) {
    Utilities.sleep(1500);
    result = syncWickCentral(true);
  }
  if (result && result.ok === true) return result;
  var category = String(result && result.category || 'unknown');
  var reason = category === 'authorization'
    ? 'Google Classroom permission is still missing. Review the requested access and try again.'
    : category === 'configuration'
      ? 'The bridge configuration is invalid. Ask a WickCentral administrator to check Apps Script settings.'
      : category === 'temporary'
        ? 'WickCentral or Google Classroom could not be reached. Wait a moment and try again.'
        : result && result.busy
          ? 'Another sync is still running. Wait a moment and try again.'
          : 'The test sync did not finish. Open Apps Script executions for the detailed error.';
  throw new Error('WickCentral could not connect or repair Google Classroom sync. ' + reason);
}

function pairingAccount_() {
  var email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('Google did not expose your school email. The web app must execute as the user accessing it and be limited to the school domain.');
  return {email: email, name: email.split('@')[0].replace(/[._-]+/g, ' ')};
}

// Kept only so a setup trigger created by an older deployment can finish.
// Current deployments use the recurring trigger for the first background sync.
function syncWickCentralOnce() {
  PropertiesService.getUserProperties().deleteProperty('SYNC_QUEUED_AT');
  cleanupOneShotTriggers_();
  installSyncTrigger_();
  return syncWickCentral(true);
}

function cleanupOneShotTriggers_(triggers) {
  var candidates = triggers || ScriptApp.getProjectTriggers().filter(function(trigger) { return trigger.getHandlerFunction() === 'syncWickCentralOnce'; });
  var removed = 0, failed = 0;
  candidates.forEach(function(trigger) {
    try { ScriptApp.deleteTrigger(trigger); removed++; }
    catch (_) { failed++; }
  });
  if (failed) console.warn('WickCentral could not remove ' + failed + ' finished setup trigger(s).');
  return {removed: removed, failed: failed};
}

function syncWickCentral(force) {
  var properties = PropertiesService.getUserProperties();
  // Trigger creation can require interactive authorization or hit a per-user
  // quota. Only the browser repair flow may replace a trigger. A trigger that
  // is already running should always continue into the guarded sync cycle.
  var nextSyncAt = Number(properties.getProperty('NEXT_SYNC_AT') || 0);
  if (!force && nextSyncAt > Date.now()) return {deferred: true, retryAt: nextSyncAt};
  var lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return {busy: true};
  try {
    var source = hostedRuntime_();
    var result = eval(source + '\nrunSyncCycle_();');
    clearSyncFailure_(properties);
    return result;
  } catch (error) {
    var failure = recordSyncFailure_(properties, error);
    if (failure.count === 1 || failure.count === 4 || failure.count % 16 === 0) reportSyncFailure_(error, failure);
    console.warn('WickCentral sync deferred: ' + failure.category + ', retry at ' + new Date(failure.nextRetryAt).toISOString());
    return {ok: false, retryable: failure.retryable, category: failure.category, retryAt: failure.nextRetryAt};
  } finally {
    lock.releaseLock();
  }
}

function clearSyncFailure_(properties) {
  ['LAST_ERROR', 'LAST_ERROR_AT', 'LAST_ERROR_CATEGORY', 'SYNC_FAILURE_COUNT', 'NEXT_SYNC_AT'].forEach(function(key) { properties.deleteProperty(key); });
  properties.setProperty('LAST_SUCCESS_AT', String(Date.now()));
}

function classifySyncError_(error) {
  if (error && error.category) return {category: String(error.category), retryable: error.retryable === true};
  var message = String(error && error.message || error || '');
  if (/permission|authorization|authorize|access denied|not authorized|insufficient authentication/i.test(message)) return {category: 'authorization', retryable: false};
  if (/WICKCENTRAL_|Script Properties|runtime signature|runtime version|runtime size/i.test(message)) return {category: 'configuration', retryable: false};
  if (/rate limit|quota|service unavailable|backend error|internal error|timed out|timeout|try again|temporar|HTTP (408|425|429|5\d\d)/i.test(message)) return {category: 'temporary', retryable: true};
  return {category: 'unknown', retryable: false};
}

function recordSyncFailure_(properties, error) {
  var classification = classifySyncError_(error);
  var count = Math.min(1000, Number(properties.getProperty('SYNC_FAILURE_COUNT') || 0) + 1);
  var delay = classification.retryable ? SYNC_BACKOFF_MS_[Math.min(count - 1, SYNC_BACKOFF_MS_.length - 1)] : SYNC_BACKOFF_MS_[SYNC_BACKOFF_MS_.length - 1];
  var nextRetryAt = Date.now() + delay;
  properties.setProperties({
    LAST_ERROR: String(error && error.message || error).slice(0, 800),
    LAST_ERROR_AT: String(Date.now()),
    LAST_ERROR_CATEGORY: classification.category,
    SYNC_FAILURE_COUNT: String(count),
    NEXT_SYNC_AT: String(nextRetryAt)
  }, false);
  return {category: classification.category, retryable: classification.retryable, count: count, nextRetryAt: nextRetryAt};
}

function reportSyncFailure_(error, failure) {
  try {
    var email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
    if (!email) return;
    post_('report', {
      email: email,
      message: String(error.message || error).slice(0, 500),
      stack: String(error.stack || '').slice(0, 4000),
      runtimeVersion: String(PropertiesService.getScriptProperties().getProperty('WICKCENTRAL_RUNTIME_VERSION') || ''),
      category: String(failure && failure.category || 'unknown'),
      retryable: !!(failure && failure.retryable),
      failureCount: Number(failure && failure.count || 1)
    }, {maxAttempts: 1});
  } catch (_) {}
}

function hostedRuntime_() {
  var properties = PropertiesService.getScriptProperties();
  var cached = readRuntime_(properties);
  var checkedAt = Number(properties.getProperty('WICKCENTRAL_RUNTIME_CHECKED_AT') || 0);
  if (cached && Date.now() - checkedAt < RUNTIME_CHECK_INTERVAL_MS_) return cached;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    if (cached) return cached;
    lock.waitLock(20000);
  }
  try {
    cached = readRuntime_(properties);
    checkedAt = Number(properties.getProperty('WICKCENTRAL_RUNTIME_CHECKED_AT') || 0);
    if (cached && Date.now() - checkedAt < RUNTIME_CHECK_INTERVAL_MS_) return cached;
    try {
      var update = fetchRuntime_(properties);
      writeRuntime_(properties, update.source, update.version);
      properties.deleteProperty('WICKCENTRAL_RUNTIME_UPDATE_ERROR');
      return update.source;
    } catch (error) {
      properties.setProperty('WICKCENTRAL_RUNTIME_UPDATE_ERROR', String(error.message || error).slice(0, 800));
      properties.setProperty('WICKCENTRAL_RUNTIME_CHECKED_AT', String(Date.now()));
      if (cached) return cached;
      throw error;
    }
  } finally {
    lock.releaseLock();
  }
}

function fetchRuntime_(properties) {
  var origin = wickCentralOrigin_(properties);
  var secret = String(properties.getProperty('WICKCENTRAL_SHARED_SECRET') || '');
  var configured = String(properties.getProperty('WICKCENTRAL_SCRIPT_URL') || '');
  var url = configured || origin + '/bridge/v1/runtime';
  if (url !== origin + '/bridge/v1/runtime') throw new Error('WICKCENTRAL_SCRIPT_URL must be the WickCentral runtime endpoint.');
  var response, lastError;
  for (var attempt = 0; attempt <= BRIDGE_RETRY_DELAYS_MS_.length; attempt++) {
    try {
      response = UrlFetchApp.fetch(url, {method: 'get', muteHttpExceptions: true, followRedirects: false});
      if (!transientHttpStatus_(response.getResponseCode()) || attempt === BRIDGE_RETRY_DELAYS_MS_.length) break;
    } catch (error) {
      lastError = error;
      if (attempt === BRIDGE_RETRY_DELAYS_MS_.length) throw bridgeError_('WickCentral runtime could not be reached after ' + (attempt + 1) + ' attempts.', true, 'temporary', 0, attempt + 1);
    }
    Utilities.sleep(retryDelay_(response, attempt));
  }
  if (!response) throw lastError || new Error('WickCentral runtime could not be reached.');
  if (response.getResponseCode() !== 200) throw bridgeError_('WickCentral runtime update returned HTTP ' + response.getResponseCode() + '.', transientHttpStatus_(response.getResponseCode()), transientHttpStatus_(response.getResponseCode()) ? 'temporary' : 'configuration', response.getResponseCode(), BRIDGE_RETRY_DELAYS_MS_.length + 1);
  var source = response.getContentText();
  if (source.length < 1000 || source.length > 120000) throw new Error('WickCentral returned an invalid runtime size.');
  var headers = response.getHeaders(), version = String(headers['X-WickCentral-Runtime-Version'] || headers['x-wickcentral-runtime-version'] || '');
  var signature = String(headers['X-WickCentral-Runtime-Signature'] || headers['x-wickcentral-runtime-signature'] || '');
  if (!/^\d+\.\d+\.\d+$/.test(version) || source.indexOf('/* WICKCENTRAL_RUNTIME:' + version + ' */') !== 0) throw new Error('WickCentral returned an invalid runtime version.');
  var expected = hex_(Utilities.computeHmacSha256Signature(source, secret, Utilities.Charset.UTF_8));
  if (!safeEqual_(signature, expected)) throw new Error('WickCentral runtime signature did not match.');
  return {source: source, version: version};
}

function readRuntime_(properties) {
  var count = Number(properties.getProperty('WICKCENTRAL_RUNTIME_PARTS') || 0);
  if (!Number.isInteger(count) || count < 1 || count > 30) return '';
  var source = '';
  for (var index = 0; index < count; index++) {
    var part = properties.getProperty('WICKCENTRAL_RUNTIME_' + index);
    if (part === null) return '';
    source += part;
  }
  return source;
}

function writeRuntime_(properties, source, version) {
  var oldCount = Number(properties.getProperty('WICKCENTRAL_RUNTIME_PARTS') || 0), values = {};
  var count = Math.ceil(source.length / RUNTIME_CHUNK_SIZE_);
  for (var index = 0; index < count; index++) values['WICKCENTRAL_RUNTIME_' + index] = source.slice(index * RUNTIME_CHUNK_SIZE_, (index + 1) * RUNTIME_CHUNK_SIZE_);
  values.WICKCENTRAL_RUNTIME_PARTS = String(count);
  values.WICKCENTRAL_RUNTIME_VERSION = version;
  values.WICKCENTRAL_RUNTIME_CHECKED_AT = String(Date.now());
  properties.setProperties(values, false);
  for (var stale = count; stale < oldCount; stale++) properties.deleteProperty('WICKCENTRAL_RUNTIME_' + stale);
}

function installSyncTrigger_(force) {
  var properties = PropertiesService.getUserProperties();
  cleanupOneShotTriggers_();
  var triggers = ScriptApp.getProjectTriggers().filter(function(trigger) { return trigger.getHandlerFunction() === 'syncWickCentral'; });
  if (!force && properties.getProperty('SYNC_TRIGGER_MINUTES') === '1' && properties.getProperty('SYNC_TRIGGER_SCHEMA') === SYNC_TRIGGER_SCHEMA_ && triggers.length === 1) return {replaced: false, triggerId: triggers[0].getUniqueId()};
  // Create first. If Google rejects trigger creation (quota, authorization, or
  // a temporary service error), the last known trigger remains in place.
  var replacement = ScriptApp.newTrigger('syncWickCentral').timeBased().everyMinutes(1).create();
  triggers.forEach(function(trigger) {
    if (trigger.getUniqueId() !== replacement.getUniqueId()) ScriptApp.deleteTrigger(trigger);
  });
  properties.setProperties({
    SYNC_TRIGGER_MINUTES: '1',
    SYNC_TRIGGER_SCHEMA: SYNC_TRIGGER_SCHEMA_,
    SYNC_TRIGGER_ID: String(replacement.getUniqueId()),
    SYNC_TRIGGER_REPAIRED_AT: String(Date.now())
  }, false);
  properties.deleteProperty('SYNC_SETUP_ERROR');
  return {replaced: true, triggerId: replacement.getUniqueId()};
}

function post_(kind, payload, options) {
  var properties = PropertiesService.getScriptProperties();
  var origin = wickCentralOrigin_(properties);
  var secret = String(properties.getProperty('WICKCENTRAL_SHARED_SECRET') || '');
  if (secret.length < 32) throw new Error('Set WICKCENTRAL_SHARED_SECRET in Script Properties.');
  var maxAttempts = Math.max(1, Math.min(4, Number(options && options.maxAttempts || 4)));
  var response, status, body, lastNetworkError;
  for (var attempt = 0; attempt < maxAttempts; attempt++) {
    var envelope = {version: 1, timestamp: Date.now(), nonce: Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''), kind: kind, payload: payload};
    var raw = JSON.stringify(envelope), signature = hex_(Utilities.computeHmacSha256Signature(raw, secret, Utilities.Charset.UTF_8));
    try {
      response = UrlFetchApp.fetch(origin + '/bridge/v1/' + kind, {method: 'post', contentType: 'application/json', payload: raw, headers: {'X-WickCentral-Signature': signature}, muteHttpExceptions: true, followRedirects: false});
      status = response.getResponseCode();
    } catch (error) {
      lastNetworkError = error;
      if (attempt + 1 < maxAttempts) { Utilities.sleep(retryDelay_(null, attempt)); continue; }
      throw bridgeError_('WickCentral could not be reached after ' + maxAttempts + ' attempts.', true, 'temporary', 0, maxAttempts);
    }
    if (transientHttpStatus_(status) && attempt + 1 < maxAttempts) { Utilities.sleep(retryDelay_(response, attempt)); continue; }
    try { body = JSON.parse(response.getContentText()); } catch (_) { body = null; }
    if (status >= 200 && status < 300) {
      if (!body) throw bridgeError_('WickCentral returned an unreadable response.', true, 'temporary', status, attempt + 1);
      return body;
    }
    var message = body && body.error || (transientHttpStatus_(status) ? 'WickCentral is temporarily unavailable.' : 'WickCentral rejected the bridge request.');
    var trace = responseHeader_(response, 'X-Request-ID');
    if (trace) message += ' Trace ' + trace + '.';
    throw bridgeError_(message + ' HTTP ' + status + '.', transientHttpStatus_(status), transientHttpStatus_(status) ? 'temporary' : status === 401 || status === 403 ? 'authorization' : 'request', status, attempt + 1);
  }
  throw lastNetworkError || new Error('WickCentral bridge request failed.');
}

function transientHttpStatus_(status) {
  return status === 408 || status === 425 || status === 429 || status >= 500 && status <= 599;
}

function responseHeader_(response, name) {
  if (!response || !response.getHeaders) return '';
  var headers = response.getHeaders() || {}, lower = name.toLowerCase();
  return String(headers[name] || headers[lower] || '');
}

function retryDelay_(response, attempt) {
  var retryAfter = Number(responseHeader_(response, 'Retry-After'));
  if (retryAfter > 0) return Math.min(10000, retryAfter * 1000);
  return BRIDGE_RETRY_DELAYS_MS_[Math.min(attempt, BRIDGE_RETRY_DELAYS_MS_.length - 1)];
}

function bridgeError_(message, retryable, category, status, attempts) {
  var error = new Error(message);
  error.retryable = retryable === true;
  error.category = category;
  error.status = status || 0;
  error.attempts = attempts || 1;
  return error;
}

function wickCentralOrigin_(properties) {
  var origin = String(properties.getProperty('WICKCENTRAL_URL') || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(origin)) throw new Error('Set WICKCENTRAL_URL to the WickCentral HTTPS origin in Script Properties.');
  return origin;
}

function safeEqual_(left, right) {
  left = String(left || ''); right = String(right || '');
  if (left.length !== right.length) return false;
  var difference = 0;
  for (var index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function hex_(bytes) {
  return bytes.map(function(value) { return ('0' + ((value + 256) % 256).toString(16)).slice(-2); }).join('');
}

function redirectPage_(url) {
  var origin = wickCentralOrigin_(PropertiesService.getScriptProperties());
  var callback = origin + '/auth/apps-script/callback';
  var prefix = callback + '?state=';
  if (String(url).indexOf(prefix) !== 0) throw new Error('WickCentral returned an unsafe callback URL.');
  var state = decodeURIComponent(String(url).slice(prefix.length));
  if (!/^[A-Za-z0-9_-]{40,80}$/.test(state)) throw new Error('WickCentral returned an invalid callback state.');
  return HtmlService.createHtmlOutput('<!doctype html><html><head><meta name="viewport" content="width=device-width"><base target="_top"><title>Returning to WickCentral</title><style>body{font:16px system-ui;margin:0;display:grid;min-height:100vh;place-items:center;background:#f7f8f5;color:#17231a}.card{max-width:32rem;padding:2rem;text-align:center}button{display:inline-block;margin-top:1rem;padding:.8rem 1.1rem;border:0;border-radius:.65rem;background:#1f6b45;color:white;font:inherit;font-weight:650;cursor:pointer}</style></head><body><main class="card"><h1>Returning to WickCentral</h1><p>Google access is approved. Returning to WickCentral while background sync runs.</p><form id="wickcentral-return" action="' + escapeHtml_(callback) + '" method="get" target="_top"><input type="hidden" name="state" value="' + escapeHtml_(state) + '"><button type="submit">Continue to WickCentral</button></form></main><script>document.getElementById("wickcentral-return").submit();</script></body></html>');
}

function escapeHtml_(value) {
  return String(value).replace(/[&<>"']/g, function(character) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]; });
}
