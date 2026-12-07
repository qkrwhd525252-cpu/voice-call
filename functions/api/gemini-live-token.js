// Cloudflare Pages Function
// POST /api/gemini-live-token
//
// Gemini API 키는 브라우저에 두면 안 되니까, 이 서버리스 함수가 Gemini에 "임시 토큰"을
// 만들어 주고 클라이언트에는 그 토큰만 전달해. 클라이언트는 이 토큰으로 Live API
// WebSocket에 직접 연결해. 토큰은 짧게 살아 있고 한 번만 쓸 수 있어.
//
// 서버 키 등록 방법 (코드에 직접 적지 않아요):
//   npx wrangler pages secret put GEMINI_API_KEY --project-name=bamtonghwa
//
// 주의: 엔드포인트 경로, 모델 이름, 요청 필드는 Gemini 공식 문서(Ephemeral tokens)에서
// 최신 값을 한 번 더 확인하세요.

const GEMINI_TOKEN_URL = 'https://generativelanguage.googleapis.com/v1alpha/authTokens';
const LIVE_MODEL = 'models/gemini-3.1-flash-live-preview';

export async function onRequestPost(context) {
  const { env } = context;

  if (!env.GEMINI_API_KEY) return json({ error: '서버에 GEMINI_API_KEY가 설정되어 있지 않아' }, 500);

  // 토큰은 1분 안에 세션을 시작해야 하고, 시작한 뒤에는 30분까지 쓸 수 있어.
  const expireTime = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(Date.now() + 60 * 1000).toISOString();

  let upstreamRes;
  try {
    upstreamRes = await fetch(GEMINI_TOKEN_URL, {
      method: 'POST',
      headers: {
        'x-goog-api-key': env.GEMINI_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: LIVE_MODEL,
          config: {
            sessionResumption: {},
            responseModalities: ['AUDIO']
          }
        }
      })
    });
  } catch (err) {
    return json({ error: 'Gemini 호출 실패: ' + (err && err.message) }, 502);
  }

  const text = await upstreamRes.text();
  if (!upstreamRes.ok) {
    return json({ error: 'Gemini 토큰 생성 실패 (' + upstreamRes.status + ')', detail: text.slice(0, 500) }, 502);
  }

  let data;
  try { data = JSON.parse(text); } catch { return json({ error: 'Gemini 응답을 JSON으로 읽을 수 없어' }, 502); }

  // 클라이언트는 이 name 값을 API 키 자리에 넣어서 쓰면 돼
  if (!data.name) return json({ error: 'Gemini 응답에 토큰(name)이 없어', detail: text.slice(0, 300) }, 502);

  return json({ token: data.name, model: LIVE_MODEL, expireTime });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}
