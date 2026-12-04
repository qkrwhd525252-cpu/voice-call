// Cloudflare Pages Function
// POST /api/cartesia-session
//
// 브라우저(클라이언트)에서는 Cartesia의 비밀 API 키(sk_car_...)를 절대 쓸 수 없어서,
// 이 서버리스 함수가 대신 Cartesia에 "통화 세션"을 만들어주고, 그 결과로 받은
// 1회용 {url, token}만 클라이언트에 돌려줘. 클라이언트는 이 token으로만 WebSocket에
// 연결하니까, 진짜 비밀 키는 여기(서버)에서 한 발짝도 밖으로 안 나가.
//
// 비밀 키는 코드에 적지 않고 Cloudflare Pages의 "환경 변수(시크릿)"로 등록해서 써:
//   wrangler pages secret put CARTESIA_API_KEY --project-name=bamtonghwa

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 본문이 JSON이 아니야' }, 400);
  }

  const agentId = (body && body.agentId || '').trim();
  const overrides = (body && body.overrides) || {};
  if (!agentId) return json({ error: 'agentId가 필요해' }, 400);
  if (!env.CARTESIA_API_KEY) return json({ error: '서버에 CARTESIA_API_KEY가 설정되어 있지 않아' }, 500);

  // Cartesia는 language.primary를 "ko" 같은 2글자 코드가 아니라 "ko-KR" 같은
  // BCP-47 로케일(언어-국가) 형식으로 요구해. 이 형식이 아니면 세션 생성 자체는
  // 성공하지만 웹소켓 연결 시점에 "config_error / websocket session configuration
  // was refused"로 거절당함.
  const LOCALE_MAP = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP' };

  const configOverrides = {};
  if (overrides.instructions) configOverrides.instructions = overrides.instructions;
  if (overrides.initialMessage) configOverrides.initial_message = overrides.initialMessage;
  if (overrides.language) {
    const locale = LOCALE_MAP[overrides.language] || overrides.language;
    configOverrides.language = { primary: locale };
  }
  if (overrides.voiceId || overrides.speed != null) {
    configOverrides.audio = { output: {} };
    if (overrides.voiceId) configOverrides.audio.output.voice_id = overrides.voiceId;
    if (overrides.speed != null) configOverrides.audio.output.speed = overrides.speed;
  }

  const upstreamUrl = 'https://api.cartesia.ai/v1/agents/websocket/' + encodeURIComponent(agentId) + '/sessions';

  let upstreamRes;
  try {
    upstreamRes = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        'Cartesia-Version': '2026-08-14',
        'Content-Type': 'application/json',
        'X-API-Key': env.CARTESIA_API_KEY
      },
      body: JSON.stringify({
        dynamic_variables: {},
        config_overrides: configOverrides
      })
    });
  } catch (err) {
    return json({ error: 'Cartesia 호출 실패: ' + (err && err.message) }, 502);
  }

  const text = await upstreamRes.text();
  if (!upstreamRes.ok) {
    return json({ error: 'Cartesia 세션 생성 실패 (' + upstreamRes.status + ')', detail: text.slice(0, 500) }, 502);
  }

  let data;
  try { data = JSON.parse(text); } catch { return json({ error: 'Cartesia 응답을 JSON으로 읽을 수 없어' }, 502); }

  if (!data.url || !data.token) {
    return json({ error: 'Cartesia 응답에 url/token이 없어', detail: text.slice(0, 500) }, 502);
  }

  return json({ url: data.url, token: data.token, call_id: data.call_id });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' }
  });
}
