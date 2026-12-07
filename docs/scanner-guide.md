# MessMate Live Gate QR Scanner Guide (`docs/scanner-guide.md`)

Operational guide for running and troubleshooting the `/admin/scanner` ("QR Scanner") webcam gate terminal.

---

## 1. Camera Setup (Laptop / Desktop)

1. Open **`http://localhost:3000/admin/scanner`** (or the production HTTPS URL) in Chrome, Edge, or Brave.
2. Click **Start Camera Scanner** in the top-right header (the browser is never prompted for camera access until you click Start).
3. Select your gate webcam from the **Camera** dropdown (`Default Webcam` or a specific USB/built-in webcam). Your selection is saved locally in `localStorage` with zero personal data.

### Allowing Camera Permissions

- **Google Chrome / Microsoft Edge**
  1. Click the **site settings / tune icon** directly to the left of the URL bar.
  2. Toggle **Camera** to **Allow**.
  3. Refresh or click **Start Camera Scanner** (or check `chrome://settings/content/camera` / `edge://settings/content/camera`).
- **Brave Browser**
  1. Click the **site settings / tune icon** in the address bar and set **Camera** to **Allow**.
  2. Check **Brave Shields** (lion icon) and ensure fingerprinting/device blocking does not block WebRTC camera access.
  3. Verify `brave://settings/content/camera` lists the origin as allowed.
- **Windows Camera Privacy Settings**
  1. Open **Windows Settings -> Privacy & security -> Camera**.
  2. Turn **On** both **Camera access** and **Let desktop apps access your camera** (and ensure browser access is enabled).

---

## 2. Scanning Student Phone Screens

- Ask students to open **`/qr`** on their phone before reaching the counter and keep screen brightness at medium–high.
- Hold the phone **20–35 cm** from the webcam at a slight tilt if overhead dining-hall lights reflect off the glass.
- When a QR code is decoded:
  - **Pause & Verdict**: The scanner pauses automatically (`2.5s` on `VALID`, `4.0s` on rejected passes) and displays the green or red/amber verdict card + check/cross viewfinder overlay. Press **Scan next** to resume immediately.
  - **Duplicate Guard**: Re-presenting the same identical token within **3 seconds** is automatically ignored to prevent accidental double triggers.
  - **Audio / Vibration**: Mobile devices vibrate automatically on verdicts; optional Web Audio confirmation tones default to **Off** (`Sound: Off`) and can be toggled in the header.
  - **Battery & Privacy Guard**: All camera tracks are immediately stopped and the hardware camera light turns off when you click **Stop Camera Scanner**, navigate away from `/admin/scanner`, close the page, or leave the browser tab hidden for more than **60 seconds**.

---

## 3. Phone-on-Wi-Fi vs `localhost` Rule (LAN / HTTP)

- Browsers strictly enforce **`isSecureContext`** for `navigator.mediaDevices.getUserMedia`:
  - **Allowed**: `https://...` and **`http://localhost` / `http://127.0.0.1`**
  - **Blocked**: Plain `http://192.168.x.x:3000` LAN IP URLs!
- **Recommended setup for a two-device demo (Laptop + Phone on Wi-Fi)**:
  - Run `/admin/scanner` on the **laptop at `http://localhost:3000/admin/scanner`** (webcam works natively).
  - Have the **student open `http://<laptop-lan-ip>:3000/qr` on their phone** (generating a QR code does **not** need camera permissions and works cleanly over LAN HTTP), then hold the phone screen up to the laptop's webcam!
  - If you need camera capture on a secondary device over Wi-Fi, access the app through an **HTTPS** tunnel (e.g., Cloudflare Tunnel / ngrok) so `window.isSecureContext` is true.

---

## 4. Troubleshooting Verdicts & Camera Errors

| Status / Verdict               | Meaning                                            | Resolution                                                                             |
| ------------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Idle**                       | Camera stopped (hardware light off)                | Press **Start Camera Scanner** when ready                                              |
| **Starting camera**            | Requesting webcam media stream                     | Wait 1–2s or check OS permission prompt                                                |
| **Scanning**                   | Live optical QR scanning (~10 checks/sec)          | Present student QR pass to viewfinder                                                  |
| **Paused**                     | Holding decoded frame during verdict display       | Wait 2.5s/4s or click **Scan next**                                                    |
| **Camera blocked**             | Permission denied, busy app, or insecure origin    | Follow Chrome/Edge/Brave/Windows steps above, or close Zoom/Meet/Teams                 |
| **No camera**                  | No video input hardware found                      | Connect USB/laptop camera or use **Paste QR token** / **Manual Lookup**                |
| **VALID**                      | Pass marked `SERVED` in DB atomically              | Serve meal ("Valid, serve meal.")                                                      |
| **ALREADY_SERVED**             | Pass was already served (`QR` or `Manual`)         | Do not serve a second meal; verify timestamp on card                                   |
| **EXPIRED_CODE**               | Authentic pass token rotated past 30s + 5s grace   | Reject screenshot; ask student to let `/qr` refresh live                               |
| **TOO_EARLY / OUTSIDE_WINDOW** | Outside IST meal hours                             | Serve only during active Breakfast/Lunch/Dinner hours (or Late Override if authorized) |
| **CANCELLED / REVOKED**        | Meal cancelled by student or admin revoked pass    | Do not serve meal                                                                      |
| **PLAN_EXPIRED / SUSPENDED**   | Plan past active + grace days or account suspended | Direct student to renewal / admin desk                                                 |
| **INVALID**                    | Unrecognized, corrupted, or tampered QR token      | Reject without leaking pass details; try manual MESS ID lookup if needed               |

---

## 5. Live Demo Walkthrough (`DEMO_MODE=true`)

When running locally in non-production **`DEMO_MODE=true`**, `/admin/scanner` includes a **Demo Walkthrough Tools** panel at the bottom:

1. **Test Outside Meal Hours**: Set **Demo Gate Time** to `Lunch Window` (or `Breakfast`/`Dinner`) so passes verify live at any time of day.
2. **Valid Live Scan + Double-Serve Guard**:
   - Open `/qr` for an approved student (or student phone on LAN).
   - Click **Start Camera Scanner** and hold the QR up to your laptop camera -> displays green **VALID** + student photo, increments **Verified**, and records in **Recent Gate Scans**.
   - Wait 2.5s and present the live code again -> displays **ALREADY_SERVED** with timestamp and increments **Rejected**.
3. **Screenshot Replay Test (`Scan from image`)**:
   - Save/upload an older screenshot (`>35s` old) via **Scan from image** -> shows **EXPIRED_CODE** ("Expired QR code (possible screenshot)...").
4. **Reset Demo State**: Click **Reset today's scans** for the demo meal to return today's `SERVED` passes back to `ISSUED` and reset today's visible gate counters while preserving PostgreSQL immutability on `scan_events`.
