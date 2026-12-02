export class TelegramError extends Error {
  constructor(code,uncertain=false,retryAfter=60){super(code);this.code=code;this.uncertain=uncertain;this.retryAfter=retryAfter;}
}

export async function telegram(env,method,params={},options={}) {
  const fetcher=options.fetcher||fetch;
  let response;
  try {
    response=await fetcher(`https://api.telegram.org/bot${env.TG_TOKEN}/${method}`,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params),
      signal:AbortSignal.timeout(options.timeoutMs||8000)
    });
  } catch {throw new TelegramError('telegram_connection',true);}
  let result;
  try {result=await response.json();} catch {
    // An unstructured gateway error cannot prove that Telegram rejected the send.
    throw new TelegramError(response.ok?'telegram_invalid_response':'telegram_http_'+response.status,true);
  }
  if(!response.ok||!result?.ok) {
    const retry=Number(result?.parameters?.retry_after);
    throw new TelegramError('telegram_http_'+(response.ok?Number(result?.error_code)||400:response.status),result?.ok!==false,Number.isFinite(retry)&&retry>0?retry:60);
  }
  if(!result.result||(method==='sendMessage'&&!Number.isSafeInteger(result.result.message_id))) throw new TelegramError('telegram_invalid_response',true);
  return result.result;
}
