// Cloudflare Pages Function
// POST /api/typecast-tts
//
// Typecast API 키(비밀 키)는 브라우저 코드에 넣으면 누구나 볼 수 있어서,
// 이 서버리스 함수가 대신 Typecast를 호출하고 만들어진 음성(오디오)만 돌려줘.
//
// 비밀 키 등록 방법 (코드에 직접 적지 않아요):
//   wrangler pages secret put TYPECAST_API_KEY --project-name=bamtonghwa
//
// 요청 본문 예시:
//   { "text": "안녕, 오늘 뭐 했어?", "voiceId": "tc_xxxxxxxx", "language": "kor" }
//
// 주의: Typecast API 엔드포인트/요청 형식은 공식 문서(typecast.ai 개발자 문서)에서
// 최신 값을 한 번 더 확인하세요.

const TYPECAST_URL = 'https://api.typecast.ai/v1/text-to-speech';

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 본문이 JSON이 아니야' }, 400);
  }

  const text = ((body && body.text) || '').trim();
  const voiceId = ((body && body.voiceId) || '').trim();
  const language = ((body && body.language) || 'kor').trim();
  if (!text) return json({ error: 'text가 필요해' }, 400);
  if (!voiceId) return json({ error: 'voiceId가 필요해' }, 400);
  // 서버 시크릿(TYPECAST_API_KEY)이 있으면 그걸 쓰고, 없으면 요청에 담긴 키를 씀
  const apiKey = env.TYPECAST_API_KEY || ((body && body.apiKey) || '').trim();
  if (!apiKey) return json({ error: 'Typecast API 키가 없어 (설정에 입력하거나 서버에 등록해 줘)' }, 400);

  let upstreamRes;
  try {
    upstreamRes = await fetch(TYPECAST_URL, {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        voice_id: voiceId,
        text,
        model: 'ssfm-v30',
        language
      })
    });
  } catch (err) {
    return json({ error: 'Typecast 호출 실패: ' + (err && err.message) }, 502);
  }

  if (!upstreamRes.ok) {
    const detail = (await upstreamRes.text()).slice(0, 500);
    return json({ error: 'Typecast 음성 생성 실패 (' + upstreamRes.status + ')', detail }, 502);
  }

  // 성공하면 오디오 바이너리를 그대로 전달
  const contentType = upstreamRes.headers.get('Content-Type') || 'audio/wav';
  return new Response(upstreamRes.body, {
    status: 200,
    headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' }
  });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' }
  });
}
