/**
 * Sumo Party — Runtime Backend Configuration
 * Populated at build time from environment variables (VITE_SERVER_URL / SERVER_URL / BACKEND_URL).
 * Never stores secrets or database credentials.
 */
(function (global) {
  'use strict';

  var injected = global.SUMO_CONFIG && typeof global.SUMO_CONFIG.SERVER_URL === 'string'
    ? global.SUMO_CONFIG.SERVER_URL
    : '';

  function normalizeBase(url) {
    return String(url || '').trim().replace(/\/+$/, '');
  }

  function isLocalHost() {
    var host = (global.location && global.location.hostname) || '';
    return host === 'localhost' || host === '127.0.0.1';
  }

  function getServerUrl() {
    var configured = normalizeBase(injected);
    if (configured) return configured;

    if (global.location && global.location.protocol === 'file:') {
      return 'http://localhost:3000';
    }
    if (isLocalHost()) {
      var port = global.location.port;
      if (!port || port === '3000') {
        return global.location.origin;
      }
      // Local standalone frontend dev server -> default local backend
      return 'http://' + global.location.hostname + ':3000';
    }
    // Production without env override: same-origin fallback (no hardcoded localhost!)
    return global.location ? normalizeBase(global.location.origin) : '';
  }

  function apiUrl(path) {
    var p = String(path || '');
    if (/^https?:\/\//i.test(p)) return p;
    var base = getServerUrl();
    if (!base) return p;
    return base + (p.charAt(0) === '/' ? p : '/' + p);
  }

  function getWsUrl() {
    var base = getServerUrl();
    if (base) {
      return base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    }
    var proto = (global.location && global.location.protocol === 'https:') ? 'wss:' : 'ws:';
    return proto + '//' + (global.location ? global.location.host : 'localhost:3000');
  }

  global.SUMO_CONFIG = Object.assign({}, global.SUMO_CONFIG || {}, {
    SERVER_URL: normalizeBase(injected)
  });

  global.SumoConfig = {
    getServerUrl: getServerUrl,
    apiUrl: apiUrl,
    getWsUrl: getWsUrl,
    hasExplicitServerUrl: function () {
      return Boolean(normalizeBase(injected)) || isLocalHost();
    }
  };
})(window);
