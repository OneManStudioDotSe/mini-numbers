/** Mini Numbers Analytics Tracker — https://github.com/OneManStudioDotSe/mini-numbers */
(function() {
    var s = document.currentScript;
    var key = s.getAttribute('data-project-key');
    // Default to the Mini Numbers server this script was loaded from, not the website's own origin
    var endpoint = s.getAttribute('data-api-endpoint') || new URL(s.src).origin + '/collect';
    if (!key) return;

    // Visitors whose browser asks not to be tracked (Global Privacy Control or Do Not Track) are not counted,
    // unless the site opts out with data-respect-privacy-signals="false". track() stays callable as a no-op.
    var dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
    if (s.getAttribute('data-respect-privacy-signals') !== 'false' &&
        (navigator.globalPrivacyControl === true || dnt === '1' || dnt === 'yes')) {
        window.MiniNumbers = { track: function() {} };
        return;
    }

    // Configurable options via data attributes
    var heartbeatInterval = parseInt(s.getAttribute('data-heartbeat-interval')) || 30000;
    var spaEnabled = s.getAttribute('data-disable-spa') !== 'true';

    // Session ID (per tab, no cookies)
    var sid = null;
    try {
        sid = sessionStorage.getItem('mn_sid');
        if (!sid) {
            var a = new Uint8Array(16);
            crypto.getRandomValues(a);
            sid = Array.from(a, function(b) { return ('0' + b.toString(16)).slice(-2); }).join('');
            sessionStorage.setItem('mn_sid', sid);
        }
    } catch (e) {
        // Fallback for browsers with disabled storage (e.g. private mode)
        sid = 'anon-' + Math.random().toString(36).substring(2, 15);
    }

    // UTM parameter extraction and persistence
    function getUtmParams() {
        var params = new URLSearchParams(location.search);
        var map = {utm_source:'utmSource', utm_medium:'utmMedium', utm_campaign:'utmCampaign', utm_term:'utmTerm', utm_content:'utmContent'};
        var utm = {};
        for (var k in map) { var v = params.get(k); if (v) utm[map[k]] = v; }
        
        try {
            if (Object.keys(utm).length) sessionStorage.setItem('mn_utm', JSON.stringify(utm));
            return JSON.parse(sessionStorage.getItem('mn_utm') || '{}');
        } catch(e) { 
            return utm; // Return current UTMs even if storage fails
        }
    }

    // Offline queue: persist failed events and replay on reconnect
    var MN_QUEUE_KEY = 'mn_queue';
    var MN_QUEUE_MAX = 20;

    function queuePush(payload) {
        try {
            var queue = JSON.parse(localStorage.getItem(MN_QUEUE_KEY) || '[]');
            if (!Array.isArray(queue)) queue = [];
            if (queue.length < MN_QUEUE_MAX) {
                queue.push(payload);
                localStorage.setItem(MN_QUEUE_KEY, JSON.stringify(queue));
            }
        } catch (e) { /* storage unavailable */ }
    }

    function queueDrain() {
        try {
            var queue = JSON.parse(localStorage.getItem(MN_QUEUE_KEY) || '[]');
            // Take the queue before sending: several tabs of one site come back online at the same moment,
            // and the others must find nothing left to send a second time.
            localStorage.removeItem(MN_QUEUE_KEY);
            if (!Array.isArray(queue)) return;
            for (var i = 0; i < queue.length; i++) {
                // A refused event goes back, behind whatever another tab queued meanwhile
                if (!navigator.sendBeacon(endpoint + '?key=' + key, JSON.stringify(queue[i]))) queuePush(queue[i]);
            }
        } catch (e) { /* storage unavailable */ }
    }

    // Drain queued events on page load (handles previous offline session)
    queueDrain();

    // Drain on reconnect
    window.addEventListener('online', queueDrain);

    // A web address without its query string and fragment, which can carry tokens, search terms or email addresses
    function bare(address) {
        try {
            var u = new URL(address, location.origin);
            return u.protocol.indexOf('http') === 0 ? (u.origin + u.pathname).substring(0, 512) : null;
        } catch (e) { return null; }
    }

    // The referrer goes with this page load's first pageview only: document.referrer stays the same through
    // in-app navigation, and a link from the site's own pages is not a traffic source
    var ref = null;
    try {
        if (document.referrer && new URL(document.referrer).hostname !== location.hostname) ref = bare(document.referrer);
    } catch (e) { /* ignore an invalid referrer */ }

    // Send event to server
    function send(type, eventName, extra) {
        var payload = {
            path: location.pathname,
            referrer: null,
            sessionId: sid,
            type: type || 'pageview'
        };
        if (eventName) payload.eventName = eventName;
        // Merge the referrer and UTM params for pageview events
        if (type === 'pageview') {
            payload.referrer = ref;
            ref = null;
            var utm = getUtmParams();
            for (var k in utm) payload[k] = utm[k];
        }
        // Merge any extra fields (scrollDepth, targetUrl, properties)
        if (extra) { for (var k in extra) payload[k] = extra[k]; }
        // sendBeacon returns true even with no network (the browser then drops the request),
        // so queue explicitly while offline and only fall back on a refused beacon otherwise.
        // A heartbeat is not worth replaying later, and would fill the queue ahead of page views.
        var keep = type !== 'heartbeat';
        if (navigator.onLine === false) { if (keep) queuePush(payload); return; }
        var sent = navigator.sendBeacon(endpoint + '?key=' + key, JSON.stringify(payload));
        if (!sent && keep) queuePush(payload);
    }

    // Initial pageview
    send('pageview');

    // Heartbeat (pauses when tab is hidden, and does not start in a tab opened in the background)
    var hb = document.hidden ? null : setInterval(function() { send('heartbeat'); }, heartbeatInterval);

    document.addEventListener('visibilitychange', function() {
        if (document.hidden) {
            if (hb) {
                clearInterval(hb);
                hb = null;
            }
        } else {
            if (!hb) {
                hb = setInterval(function() { send('heartbeat'); }, heartbeatInterval);
            }
        }
    });

    // Scroll depth tracking
    var scrollThresholds = [25, 50, 75, 100];
    var scrollFired = {};

    function getScrollPercent() {
        var h = document.documentElement;
        var b = document.body;
        var st = window.pageYOffset || h.scrollTop || b.scrollTop || 0;
        // The window's height, not body.clientHeight: in a standards-mode page that is the whole page
        var sh = Math.max(h.scrollHeight, b.scrollHeight) - window.innerHeight;
        return sh > 0 ? Math.round((st / sh) * 100) : 0;
    }

    window.addEventListener('scroll', function() {
        var pct = getScrollPercent();
        for (var i = 0; i < scrollThresholds.length; i++) {
            var t = scrollThresholds[i];
            if (pct >= t && !scrollFired[t]) {
                scrollFired[t] = true;
                send('scroll', null, { scrollDepth: t });
            }
        }
    });

    // Outbound link and file download tracking
    var fileExts = /\.(pdf|zip|xlsx?|docx?|pptx?|csv|rar|7z|tar|gz|dmg|exe|mp3|mp4|avi|mov)$/i;

    document.addEventListener('click', function(e) {
        var link = e.target.closest ? e.target.closest('a') : null;
        if (!link || !link.href) return;
        try {
            var url = new URL(link.href, location.origin);
            // File download detection
            if (fileExts.test(url.pathname)) {
                var fname = url.pathname.split('/').pop() || url.pathname;
                try { fname = decodeURIComponent(fname); } catch (_) {}
                var file = bare(link.href);
                if (file) send('download', fname.substring(0, 100), { targetUrl: file });
                return;
            }
            // Outbound link detection (different hostname)
            if (url.hostname && url.hostname !== location.hostname && url.protocol.indexOf('http') === 0) {
                send('outbound', url.hostname, { targetUrl: bare(link.href) });
            }
        } catch(ex) { /* ignore invalid URLs */ }
    });

    // SPA support via History API (can be disabled)
    if (spaEnabled) {
        var lastPath = location.pathname;
        function onNav() {
            if (lastPath !== location.pathname) {
                lastPath = location.pathname;
                scrollFired = {}; // Reset scroll tracking for new page
                send('pageview');
            }
        }

        var origPush = history.pushState;
        var origReplace = history.replaceState;
        history.pushState = function() { origPush.apply(this, arguments); onNav(); };
        history.replaceState = function() { origReplace.apply(this, arguments); onNav(); };
        window.addEventListener('popstate', onNav);
    }

    // Public API for custom event tracking with optional properties
    window.MiniNumbers = {
        track: function(name, props) {
            var extra = {};
            if (props && typeof props === 'object') {
                extra.properties = JSON.stringify(props);
            }
            send('custom', name, extra);
        }
    };
})();
