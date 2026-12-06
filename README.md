# RoadGuard AI

Citizens report road hazards with a photo. AI checks the photo is real and matches the problem. Inspectors
visit, assess the road with photo evidence (also AI-checked), and move the complaint through
**Pending -> Inspected -> In Progress -> Resolved** (an "after" photo is required to resolve).
Everyone can view the public map; only inspectors see the dashboard.

## One-time setup

1. **Firebase console**
   - Authentication -> Sign-in method: enable **Anonymous** (citizens) and **Email/Password** (inspectors).
   - Firestore -> Rules: paste the contents of `firestore.rules` and publish.
2. **Create an inspector**
   - Authentication -> Users -> Add user (email + password).
   - Firestore -> create collection `users`, document ID = that user's **UID**, field `role` (string) = `inspector`.
3. **Environment**: copy `.env.example` to `.env` and fill it in.
4. **AI validation server** (recommended)
   ```
   cd server
   npm install
   ANTHROPIC_API_KEY=your-key FIREBASE_WEB_API_KEY=your-firebase-web-api-key npm start
   ```
   If you skip this, the app falls back to the basic in-browser COCO-SSD check (vehicles, people and
   traffic lights only; it cannot recognise potholes or broken streetlights).
5. **App**: `npm install` then `npm run dev`.

## Who can do what

| | Citizen (anonymous) | Inspector |
|---|---|---|
| View map, complaints, risk scores | yes | yes |
| File a complaint with photo | yes | yes |
| See own complaints and progress | yes (My Reports) | yes |
| Dashboard, complaint queue, photos | no | yes |
| Assess roads, change status, resolve | no | yes |

## Notes

- The old demo passcode (`roadguard`) is gone. Inspector access is enforced by Firestore rules, not by the browser.
- Citizens are identified by an anonymous Firebase account tied to their browser. Clearing browser data loses access to "My Reports".
- Photos are stored (compressed) in Firestore documents, kept separate from complaints. For heavy use, move them to Firebase Storage.
- `seed()` is available in the browser console only in dev mode, and only works when signed in as an inspector.
