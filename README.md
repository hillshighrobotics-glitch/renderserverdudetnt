# Sparky relay (Render)

A tiny server that sits on the internet. The robot page and the ESP32 both connect to it
and it passes messages between them. Nothing here talks to your router.

## Deploy on Render (about 10 minutes)

Render deploys from a Git repository, so:

1. Make a free account at github.com and create a new **private** repository (for example `sparky-relay`).
2. Unzip this folder and upload its files to the repository: on the repo page choose
   **Add file -> Upload files**, drag in `server.js`, `package.json`, `render.yaml`, `.gitignore`
   and `README.md`, then **Commit changes**.
3. Make a free account at render.com. Choose **New -> Web Service**, connect GitHub and pick the repository.
   (Or **New -> Blueprint** to use `render.yaml`.)
4. Settings: Runtime **Node**, Build Command `npm install`, Start Command `node server.js`, Instance type **Free**.
5. Under **Environment** add two variables. Make them long and random (the patcher page can generate them):
   - `ROBOT_KEY` = the password the ESP32 uses
   - `PAGE_KEY`  = the password the robot page uses
6. Deploy. When it says **Live**, open `https://YOUR-APP.onrender.com/health`. You should see `sparky relay ok`.
7. Your host is `YOUR-APP.onrender.com`. Put it in the patcher page.

## Notes

- Free Render services go to sleep when nobody calls them for a while, and the first connection after that can
  take up to a minute. If it bothers you, use a paid instance or an uptime pinger on `/health`.
  Check Render's current free-plan rules, they change.
- Keep the room name secret too: it is the private channel the robot and the page share.
- Only commands that look like `MOVE:`, `DRV:`, `FLIP:` or `TSTREAM:` ever reach the robot.
- If the page closes or loses its connection, the server tells the robot to stop.
