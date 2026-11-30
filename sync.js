/* ==========================================================================
   sync.js — 실시간 동기화 전송 계층
     1) LocalBus    : BroadcastChannel (같은 브라우저 탭끼리, 외부 연결 없음)
     2) RelayBus    : 공개 MQTT 브로커(WSS) — 작전 코드만으로 다른 기기와 공유
     3) FirebaseBus : 사용자가 직접 만든 Firebase Realtime DB (REST/SSE)
   메시지 형태
     { t:'m', m: member }   멤버 상태(위치·상태·말풍선) 갱신
     { t:'l', e: logEntry } 활동 로그
     { t:'bye', id }        퇴장
   ========================================================================== */
(function (global) {
  'use strict';

  const TOPIC_ROOT = 'pickle-hq/v1';
  const RELAY_URLS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function jsonParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

  /* ------------------------------------------------------------------ local */
  class LocalBus {
    constructor(opts) {
      this.mode = 'local';
      this.onMessage = opts.onMessage;
      this.onStatus = opts.onStatus || function () {};
      this.name = 'pickle-hq-' + (opts.room || 'default');
      this.bc = null;
    }
    connect() {
      try {
        if ('BroadcastChannel' in global) {
          this.bc = new BroadcastChannel(this.name);
          this.bc.onmessage = (ev) => {
            const d = typeof ev.data === 'string' ? jsonParse(ev.data) : ev.data;
            if (d) this.onMessage(d);
          };
        }
      } catch (e) { this.bc = null; }
      this.onStatus('on');
    }
    send(msg) {
      if (!this.bc) return;
      try { this.bc.postMessage(msg); } catch (e) {}
    }
    close() { try { this.bc && this.bc.close(); } catch (e) {} }
  }

  /* ------------------------------------------------------- minimal MQTT 3.1.1 */
  function encStr(str) {
    const b = enc.encode(str);
    return [b.length >> 8, b.length & 255, ...b];
  }
  function encRemain(n) {
    const out = [];
    do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 0x80; out.push(d); } while (n > 0);
    return out;
  }
  function mkPacket(header, body) {
    const len = encRemain(body.length);
    const out = new Uint8Array(1 + len.length + body.length);
    out[0] = header;
    out.set(len, 1);
    out.set(body, 1 + len.length);
    return out;
  }

  class MqttClient {
    constructor(url, opts) {
      this.url = url;
      this.clientId = opts.clientId;
      this.onConnect = opts.onConnect || function () {};
      this.onMessage = opts.onMessage || function () {};
      this.onClose = opts.onClose || function () {};
      this.ws = null;
      this.buf = new Uint8Array(0);
      this.pid = 1;
      this.closed = false;
      this.timer = null;
    }
    connect() {
      let ws;
      try { ws = new WebSocket(this.url, 'mqtt'); }
      catch (e) { try { ws = new WebSocket(this.url); } catch (e2) { this.onClose('ws-fail'); return; } }
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      ws.onopen = () => {
        const body = [...encStr('MQTT'), 4, 0x02, 0x00, 60, ...encStr(this.clientId)];
        ws.send(mkPacket(0x10, body));
        this.timer = setInterval(() => {
          try { ws.send(new Uint8Array([0xC0, 0x00])); } catch (e) {}
        }, 25000);
      };
      ws.onmessage = (ev) => this._feed(ev.data);
      ws.onerror = () => {};
      ws.onclose = () => {
        clearInterval(this.timer);
        if (!this.closed) this.onClose('closed');
      };
    }
    _feed(data) {
      let chunk;
      if (data instanceof ArrayBuffer) chunk = new Uint8Array(data);
      else if (typeof data === 'string') chunk = enc.encode(data);
      else if (data && data.buffer) chunk = new Uint8Array(data.buffer);
      else return;
      const merged = new Uint8Array(this.buf.length + chunk.length);
      merged.set(this.buf, 0); merged.set(chunk, this.buf.length);
      this.buf = merged;
      this._parse();
    }
    _parse() {
      let buf = this.buf;
      while (buf.length >= 2) {
        let i = 1, len = 0, mul = 1, complete = false;
        while (i < buf.length && i <= 4) {
          const d = buf[i++];
          len += (d & 127) * mul;
          mul *= 128;
          if (!(d & 128)) { complete = true; break; }
        }
        if (!complete) return;
        if (buf.length < i + len) return;
        const header = buf[0];
        const body = buf.slice(i, i + len);
        this._handle(header >> 4, header, body);
        buf = buf.slice(i + len);
      }
      this.buf = buf;
    }
    _handle(type, header, body) {
      if (type === 3) { // PUBLISH
        const tlen = (body[0] << 8) | body[1];
        const topic = dec.decode(body.slice(2, 2 + tlen));
        const payload = dec.decode(body.slice(2 + tlen));
        this.onMessage(topic, payload);
      } else if (type === 2) { // CONNACK
        this.onConnect();
      }
    }
    subscribe(filter) {
      const body = [this.pid >> 8, this.pid & 255, ...encStr(filter), 0];
      this.pid = (this.pid + 1) % 65535 || 1;
      try { this.ws.send(mkPacket(0x82, body)); } catch (e) {}
    }
    publish(topic, str) {
      const body = [...encStr(topic), ...enc.encode(str)];
      try { this.ws.send(mkPacket(0x30, body)); } catch (e) {}
    }
    close() {
      this.closed = true;
      clearInterval(this.timer);
      try { this.ws && this.ws.send(new Uint8Array([0xE0, 0x00])); } catch (e) {}
      try { this.ws && this.ws.close(); } catch (e) {}
    }
  }

  class RelayBus {
    constructor(opts) {
      this.mode = 'relay';
      this.room = opts.room;
      this.topic = (opts.topicRoot || TOPIC_ROOT) + '/' + opts.room;
      this.onMessage = opts.onMessage;
      this.onStatus = opts.onStatus || function () {};
      this.idx = 0;
      this.client = null;
      this.retry = 0;
      this.stopped = false;
      this.sendQueue = [];
    }
    connect() {
      if (this.stopped) return;
      const url = RELAY_URLS[this.idx % RELAY_URLS.length];
      this.onStatus('connecting');
      this.client = new MqttClient(url, {
        clientId: 'po' + Math.random().toString(36).slice(2, 10),
        onConnect: () => {
          this.retry = 0;
          this.client.subscribe(this.topic);
          this.onStatus('on');
          while (this.sendQueue.length) this.client.publish(this.topic, this.sendQueue.shift());
        },
        onMessage: (topic, payload) => {
          if (topic !== this.topic) return;
          const d = jsonParse(payload);
          if (d && d.t) this.onMessage(d);
        },
        onClose: () => {
          if (this.stopped) return;
          this.onStatus('off');
          this.idx++;
          this.retry++;
          const wait = Math.min(1200 * this.retry, 9000);
          setTimeout(() => this.connect(), wait);
        }
      });
      this.client.connect();
    }
    send(msg) {
      const s = JSON.stringify(msg);
      if (s.length > 6000) return;
      if (this.client && this.client.ws && this.client.ws.readyState === 1 && this.sendQueue.length === 0) {
        this.client.publish(this.topic, s);
      } else {
        this.sendQueue.push(s);
        if (this.sendQueue.length > 40) this.sendQueue.shift();
      }
    }
    close() {
      this.stopped = true;
      try { this.client && this.client.close(); } catch (e) {}
    }
  }

  /* --------------------------------------------------------------- firebase */
  class FirebaseBus {
    constructor(opts) {
      this.mode = 'firebase';
      this.base = String(opts.url || '').replace(/\/+$/, '');
      this.room = opts.room;
      this.onMessage = opts.onMessage;
      this.onStatus = opts.onStatus || function () {};
      this.membersSeen = {};
      this.logSeen = {};
      this.es = null;
      this.poll = null;
      this.stopped = false;
      this.path = this.base + '/pickle_hq/rooms/' + encodeURIComponent(this.room);
    }
    connect() {
      if (!/^https?:\/\//.test(this.base)) { this.onStatus('off'); return; }
      this.onStatus('connecting');
      this._listen();
      // 8초 안에 첫 응답이 없으면 폴링으로 전환
      setTimeout(() => {
        if (!this.stopped && !this._got) {
          try { this.es && this.es.close(); } catch (e) {}
          this._poll();
        }
      }, 8000);
    }
    _listen() {
      try {
        this.es = new EventSource(this.path + '.json');
      } catch (e) { this._poll(); return; }
      this.es.onopen = () => this.onStatus('on');
      this.es.onmessage = (ev) => {
        this._got = true;
        this.onStatus('on');
        if (ev.data === 'null') return;
        const data = jsonParse(ev.data);
        if (data) this._ingest(data);
      };
      this.es.onerror = () => {
        this.onStatus('off');
        if (!this._got) { this._poll(); }
      };
    }
    _poll() {
      if (this.stopped || this.poll) return;
      const tick = async () => {
        if (this.stopped) return;
        try {
          const r = await fetch(this.path + '.json', { cache: 'no-store' });
          const d = await r.json();
          if (d) { this._ingest(d); this.onStatus('on'); }
          else this.onStatus('on');
        } catch (e) { this.onStatus('off'); }
      };
      tick();
      this.poll = setInterval(tick, 2600);
    }
    _ingest(data) {
      const members = data.members || {};
      Object.keys(members).forEach((id) => {
        const m = members[id];
        if (!m || !m.id) return;
        const sig = JSON.stringify(m);
        if (this.membersSeen[id] === sig) return;
        this.membersSeen[id] = sig;
        this.onMessage({ t: 'm', m: m });
      });
      const logs = data.log || {};
      Object.keys(logs).forEach((k) => {
        if (this.logSeen[k]) return;
        this.logSeen[k] = 1;
        this.onMessage({ t: 'l', e: logs[k] });
      });
    }
    async send(msg) {
      try {
        if (msg.t === 'm') {
          await fetch(this.path + '/members/' + encodeURIComponent(msg.m.id) + '.json?print=silent', {
            method: 'PUT', body: JSON.stringify(msg.m)
          });
        } else if (msg.t === 'l') {
          await fetch(this.path + '/log.json?print=silent', {
            method: 'POST', body: JSON.stringify(msg.e)
          });
        } else if (msg.t === 'bye') {
          await fetch(this.path + '/members/' + encodeURIComponent(msg.id) + '.json', { method: 'DELETE' });
        }
      } catch (e) { this.onStatus('off'); }
    }
    close() {
      this.stopped = true;
      try { this.es && this.es.close(); } catch (e) {}
      clearInterval(this.poll);
    }
  }

  global.SYNC = {
    create(modeKind, opts) {
      if (modeKind === 'relay') return new RelayBus(opts);
      if (modeKind === 'firebase') return new FirebaseBus(opts);
      return new LocalBus(opts);
    },
    RELAY_URLS
  };
})(window);
