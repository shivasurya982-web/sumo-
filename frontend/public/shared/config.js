/**
 * Sumo Party — Centralized Backend URL & Endpoint Configuration
 * Priority:
 *   1) Build-time injected SERVER_URL (from Vercel VITE_SERVER_URL / SERVER_URL / BACKEND_URL)
 *   2) Local development (localhost / 127.0.0.1 -> port 3000 or current origin on port 3000)
 *   3) Production Render backend fallback ('https://sumo-party-backend.onrender.com')
 *      so hosted Vercel builds never accidentally target sumoparty.vercel.app for /health or WebSockets.
 * Never stores database credentials or private secrets.
 */
(function (global) {
  'use strict';

  var PRODUCTION_RENDER_BACKEND = 'https://sumo-party-backend.onrender.com';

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

  function isLocalNetworkIp() {
    var host = (global.location && global.location.hostname) || '';
    return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host);
  }

  function getServerUrl() {
    var configured = normalizeBase(injected);
    if (configured) return configured;

    if (global.location && global.location.protocol === 'file:') {
      return 'http://localhost:3000';
    }

    if (isLocalHost() || isLocalNetworkIp()) {
      var port = global.location.port;
      if (!port || port === '3000') {
        return normalizeBase(global.location.origin);
      }
      return 'http://' + global.location.hostname + ':3000';
    }

    return PRODUCTION_RENDER_BACKEND;
  }

  function apiUrl(path) {
    var p = String(path || '');
    if (/^https?:\/\//i.test(p)) return p;
    var base = getServerUrl();
    if (!base) return p;
    return base + (p.charAt(0) === '/' ? p : '/' + p);
  }

  function getHealthUrl() {
    return apiUrl('/health');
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
    SERVER_URL: normalizeBase(injected) || (!isLocalHost() && !isLocalNetworkIp() ? PRODUCTION_RENDER_BACKEND : '')
  });

  global.SumoConfig = {
    getServerUrl: getServerUrl,
    getHealthUrl: getHealthUrl,
    apiUrl: apiUrl,
    getWsUrl: getWsUrl,
    hasExplicitServerUrl: function () {
      return Boolean(normalizeBase(injected));
    }
  };
})(window);
