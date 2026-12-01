/* ==========================================================================
   sync.js — Clover Office 동기화 계층 (Firebase Auth + Realtime Database)
     · Google 로그인: 마스터 계정(sungjuni99@gmail.com)만 통과
     · Realtime Database: /clover-office/v1/data/{kind}/{id} 실시간 동기화
     · 공개 릴레이(MQTT) 제거 — 읽기·쓰기 모두 규칙으로 마스터 계정만 허용
   메시지 형태 없음: 항목 단위로 그대로 읽고 씁니다.
   ========================================================================== */
(function (global) {
  'use strict';

  /* 프로젝트 설정 > 내 앱 > SDK 설정 및 구성 (공개 정보) */
  var CONFIG = {
    apiKey: 'AIzaSyDsBZwpwLzc4skrqUb9VGuTkC0iRfBcqN4',
    authDomain: 'clover-office-hq.firebaseapp.com',
    databaseURL: 'https://clover-office-hq-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'clover-office-hq',
    storageBucket: 'clover-office-hq.firebasestorage.app',
    messagingSenderId: '471854467166',
    appId: '1:471854467166:web:6a16658c7e5f21c102cccf'
  };

  var OWNER_EMAIL = 'sungjuni99@gmail.com';
  var DATA_PATH = '/clover-office/v1/data';

  var handlers = { onAuth: function () {}, onDenied: function () {},
                   onRemote: function () {}, onStatus: function () {},
                   onError: function () {} };
  var auth = null, db = null, dataRef = null, dataBound = false;
  var redirectChecked = false;

  function sdkReady() { return typeof global.firebase !== 'undefined' && global.firebase.initializeApp; }

  function init(opts) {
    opts = opts || {};
    Object.keys(opts).forEach(function (k) { if (handlers[k]) handlers[k] = opts[k]; });
    if (!sdkReady()) {
      handlers.onStatus('off');
      handlers.onError({ code: 'sdk-unavailable', message: 'Firebase SDK를 불러오지 못했어요.' });
      return;
    }
    var app;
    try {
      app = (global.firebase.apps && global.firebase.apps.length)
        ? global.firebase.app() : global.firebase.initializeApp(CONFIG);
    } catch (e) {
      handlers.onError(e);
      return;
    }
    auth = global.firebase.auth(app);
    db = global.firebase.database(app);

    auth.onAuthStateChanged(function (user) {
      if (!user) {
        detachData();
        handlers.onAuth(null);
        return;
      }
      if (String(user.email || '').toLowerCase() !== OWNER_EMAIL) {
        detachData();
        handlers.onDenied(user);
        auth.signOut().catch(function () {});
        return;
      }
      handlers.onAuth(user);
      bindData();
    });

    /* 리디렉션 로그인(팝업 차단 폴백)에서 돌아온 경우 결과 확인 */
    if (!redirectChecked) {
      redirectChecked = true;
      auth.getRedirectResult().catch(function (err) {
        if (err && err.code && err.code !== 'auth/no-auth-event') handlers.onError(err);
      });
    }
  }

  function signIn() {
    if (!auth) return;
    var provider = new global.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    auth.signInWithPopup(provider).catch(function (err) {
      var code = (err && err.code) || '';
      if (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/web-storage-unsupported' ||
          code === 'auth/cancelled-popup-request' ||
          !code) {
        /* 팝업이 막히면 같은 흐름을 리디렉션으로 */
        auth.signInWithRedirect(provider).catch(function (e2) { handlers.onError(e2 || err); });
        return;
      }
      handlers.onError(err);
    });
  }

  function signOut() {
    detachData();
    if (auth) auth.signOut().catch(function () {});
  }

  function bindData() {
    if (!db || dataBound) return;
    dataBound = true;
    handlers.onStatus('connecting');
    dataRef = db.ref(DATA_PATH);
    dataRef.on('value', function (snap) {
      handlers.onStatus('on');
      handlers.onRemote(snap.val() || {});
    }, function (err) {
      handlers.onStatus('off');
      handlers.onError(err);
    });
  }

  function detachData() {
    if (dataRef) { try { dataRef.off(); } catch (e) {} dataRef = null; }
    dataBound = false;
  }

  function push(kind, id, item) {
    if (!db) return;
    db.ref(DATA_PATH + '/' + kind + '/' + encodeURIComponent(id))
      .set(item)
      .catch(function (err) { handlers.onStatus('off'); handlers.onError(err); });
  }

  function pushAll(state) {
    if (!db) return;
    var patch = {};
    state = state || {};
    Object.keys(state).forEach(function (kind) {
      var src = state[kind] || {};
      Object.keys(src).forEach(function (id) {
        patch[kind + '/' + id] = src[id];
      });
    });
    if (!Object.keys(patch).length) return;
    db.ref(DATA_PATH).update(patch).catch(function (err) { handlers.onError(err); });
  }

  global.CLOUD = {
    CONFIG: CONFIG,
    OWNER_EMAIL: OWNER_EMAIL,
    init: init,
    signIn: signIn,
    signOut: signOut,
    push: push,
    pushAll: pushAll,
    isReady: function () { return !!db; }
  };
})(window);
