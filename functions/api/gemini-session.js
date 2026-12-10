// Cloudflare Pages Function
// POST /api/gemini-session
//
// 브라우저에서는 Gemini의 진짜 API 키를 절대 쓸 수 없어서, 이 서버리스 함수가 대신
// Gemini의 "임시 토큰(ephemeral token)" 발급 API를 호출해주고, 그 결과로 받은
// 1회용 토큰만 클라이언트에 돌려줘. 클라이언트는 이 토큰으로만 WebSocket에
// 연결하니까, 진짜 비밀 키는 여기(서버)에서 한 발짝도 밖으로 안 나가.
//
// 비밀 키는 코드에 적지 않고 Cloudflare Pages의 "환경 변수(시크릿)"로 등록해서 써:
//   wrangler pages secret put GEMINI_API_KEY --project-name=bamtonghwa

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 본문이 JSON이 아니야' }, 400);
  }

  const overrides = (body && body.overrides) || {};
  const model = (body && body.model || '').trim();
  if (!model) return json({ error: 'model(Gemini 모델명)이 필요해' }, 400);
  if (!env.GEMINI_API_KEY) return json({ error: '서버에 GEMINI_API_KEY가 설정되어 있지 않아' }, 500);

  // Gemini Live는 language.primary 같은 별도 필드 없이, speechConfig.languageCode에
  // "ko-KR" 같은 BCP-47 로케일 형식을 써.
  const LOCALE_MAP = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP' };
  const locale = LOCALE_MAP[overrides.language] || overrides.language || 'ko-KR';

  const now = Date.now();
  const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(now + 60 * 1000).toISOString();

  let upstreamRes;
  try {
    upstreamRes = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: {
        'x-goog-api-key': env.GEMINI_API_KEY,
        'Content-Type': 'application/json'
      },
      // 토큰 발급 시점에 모델/설정을 묶어두지 않고(unlocked), 클라이언트가 WS 연결 직후
      // 보내는 session setup 메시지에서 모델·시스템 프롬프트·목소리를 그대로 지정하게 해.
      // (설정을 묶으면 클라이언트가 보내는 setup 내용과 정확히 일치해야 해서 오류 소지가 큼)
      body: JSON.stringify({
        uses: 1,
        expireTime,
        newSessionExpireTime
      })
    });
  } catch (err) {
    return json({ error: 'Gemini 호출 실패: ' + (err && err.message) }, 502);
  }

  const text = await upstreamRes.text();
  if (!upstreamRes.ok) {
    return json({ error: 'Gemini 세션 생성 실패 (' + upstreamRes.status + ')', detail: text.slice(0, 500) }, 502);
  }

  let data;
  try { data = JSON.parse(text); } catch { return json({ error: 'Gemini 응답을 JSON으로 읽을 수 없어' }, 502); }

  // REST 응답은 "authTokens/xxxxx" 형태의 문자열을 name 필드로 돌려줘.
  const token = data.name;
  if (!token) {
    return json({ error: 'Gemini 응답에 토큰(name)이 없어', detail: text.slice(0, 500) }, 502);
  }

  return json({ token, model, languageCode: locale });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' }
  });
}
