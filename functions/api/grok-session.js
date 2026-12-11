// Cloudflare Pages Function
// POST /api/grok-session
//
// 브라우저에서는 xAI(그록)의 진짜 API 키를 절대 쓸 수 없어서, 이 서버리스 함수가 대신
// xAI의 "임시 클라이언트 시크릿(ephemeral client secret)" 발급 API를 호출해주고, 그 결과로
// 받은 1회용 토큰만 클라이언트에 돌려줘. 클라이언트는 이 토큰으로만 WebSocket에 연결하니까,
// 진짜 비밀 키는 여기(서버)에서 한 발짝도 밖으로 안 나가.
//
// 비밀 키는 코드에 적지 않고 Cloudflare Pages의 "환경 변수(시크릿)"로 등록해서 써:
//   wrangler pages secret put GROK_API_KEY --project-name=bamtonghwa
//
// 주의: 이 키는 xAI(console.x.ai)에서 발급받은 "xai-..." 형식의 키여야 해.
// Groq(gsk_...)는 전혀 다른 회사/서비스라 여기 쓸 수 없어.

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 본문이 JSON이 아니야' }, 400);
  }

  const model = (body && body.model) || 'grok-voice-latest';
  if (!env.GROK_API_KEY) return json({ error: '서버에 GROK_API_KEY가 설정되어 있지 않아' }, 500);

  let upstreamRes;
  try {
    upstreamRes = await fetch('https://api.x.ai/v1/realtime/client_secrets', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.GROK_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        expires_after: { seconds: 600 },
        session: { model }
      })
    });
  } catch (err) {
    return json({ error: 'xAI 호출 실패: ' + (err && err.message) }, 502);
  }

  const text = await upstreamRes.text();
  if (!upstreamRes.ok) {
    return json({ error: 'xAI 세션 생성 실패 (' + upstreamRes.status + ')', detail: text.slice(0, 500) }, 502);
  }

  let data;
  try { data = JSON.parse(text); } catch { return json({ error: 'xAI 응답을 JSON으로 읽을 수 없어' }, 502); }

  const token = data.value;
  if (!token) {
    return json({ error: 'xAI 응답에 토큰(value)이 없어', detail: text.slice(0, 500) }, 502);
  }

  return json({ token, model });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' }
  });
}
