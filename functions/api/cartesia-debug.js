// 임시 디버그용 Cloudflare Pages Function
// GET /api/cartesia-debug?agent_id=...
//
// Cartesia의 "통화 기록" API를 서버에서 대신 호출해서, 최근 통화들의
// status / end_reason / error_message 만 뽑아서 보여줘. 비밀 키(CARTESIA_API_KEY)는
// 여기서 Cartesia 호출에만 쓰이고, 응답에는 절대 포함하지 않음.
// 문제 진단이 끝나면 이 파일은 지울 것.

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const agentId = url.searchParams.get('agent_id');
  if (!agentId) return json({ error: 'agent_id 쿼리 파라미터가 필요해' }, 400);
  if (!env.CARTESIA_API_KEY) return json({ error: 'CARTESIA_API_KEY 없음' }, 500);

  const upstreamUrl = 'https://api.cartesia.ai/agents/calls?agent_id=' + encodeURIComponent(agentId) + '&limit=100';

  let res;
  try {
    res = await fetch(upstreamUrl, {
      headers: {
        'Cartesia-Version': '2026-08-14',
        'Authorization': 'Bearer ' + env.CARTESIA_API_KEY
      }
    });
  } catch (err) {
    return json({ error: 'Cartesia 호출 실패: ' + (err && err.message) }, 502);
  }

  const text = await res.text();
  if (!res.ok) {
    return json({ error: 'Cartesia 응답 실패 (' + res.status + ')', detail: text.slice(0, 1000) }, 502);
  }

  let data;
  try { data = JSON.parse(text); } catch { return json({ error: 'JSON 파싱 실패', detail: text.slice(0, 500) }, 502); }

  const calls = (data.data || []).map(c => ({
    id: c.id,
    status: c.status,
    end_reason: c.end_reason,
    error_message: c.error_message,
    start_time: c.start_time,
    end_time: c.end_time
  }));

  return json({ calls });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj, null, 2), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json' }
  });
}
