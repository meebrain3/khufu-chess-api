# khufu-chess-api · باك إند «شطرنج الملك خوفو»

- **Cloudflare Worker** بيستقبل الطلبات: تسجيل اللاعب، إنشاء غرفة، دخول غرفة، وفتح WebSocket.
- **Durable Object** لكل غرفة مباراة (`MatchRoom`): هو الحكم — كل نقلة بتتحقق على السيرفر بنفس محرّك الشطرنج بتاع التطبيق، فالغش من عميل معدّل مش ممكن.
- **نيون**: أول ما اللاعب يدخل بجوجل بيتفتح له schema لوحده `p_<google sub>` فيه بروفايله وتصنيفه وسجل مبارياته، وكل مباراة بتتسجل فيه.

## المسارات

| المسار | الوظيفة |
| --- | --- |
| `GET /api/health` | فحص إن الـ Worker شغال |
| `POST /api/players/register` | يتحقق من توكن جوجل وينشئ/يحدّث schema اللاعب |
| `GET /api/players/me` | بروفايل + آخر المباريات |
| `POST /api/matches` | غرفة جديدة + كود من ٦ حروف |
| `POST /api/matches/:code/join` | دخول الخصم |
| `GET /api/matches/:code` | حالة الغرفة |
| `GET /api/matches/:code/socket?token=` | WebSocket المباراة |

## رسائل WebSocket

من العميل: `{type:'move', from, to, promotion?, clientMoveId}` — `{type:'resign'}` — `{type:'draw-offer'}` — `{type:'draw-answer', accept}`

من السيرفر: `{type:'state', room:{fen, turn, movesSan, white, black, status, result, lastMove}}` — `{type:'error', message}`

## التشغيل والنشر

```bash
npm install
npm test                     # اختبارات منطق الغرفة على نفس محرّك الشطرنج
npx wrangler dev             # محليًا
npx wrangler secret put DATABASE_URL
npx wrangler deploy
```

`GOOGLE_CLIENT_ID` في `wrangler.toml` لازم يتطابق مع الـ OAuth client بتاع التطبيق (`com.meebrain3.khufuchess`).
