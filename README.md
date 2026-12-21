# AI Girlfriend 1.1 — AI chat backend starter

This is a mobile-friendly web prototype plus a Node.js backend. The API key stays on the server and is never placed in browser code.

## Requirements
- Node.js 20+
- An OpenAI API key with API billing enabled

## Run locally
1. Install Node.js.
2. Copy `.env.example` to `.env`.
3. Put your secret API key in `.env` as `OPENAI_API_KEY=...`.
4. Run `npm install`.
5. Run `npm start`.
6. Open `http://localhost:3000`.

Never send your API key in chat, screenshots, or the frontend. Do not upload `.env` to GitHub.

## Deploy
Deploy this folder to a Node.js host that supports persistent environment variables. Set `OPENAI_API_KEY` and optionally `OPENAI_MODEL` in the host's environment settings. The host URL then serves the app and `/api/chat`.

## Current scope
- Three original adult fictional characters (21+): Mika, Yuna, Aria.
- Uzbek, Russian, English UI and AI response language.
- AI chat through the OpenAI Responses API.
- Basic request validation, rate limiting, and security headers.

## Not included yet
Accounts, persistent server-side chat memory, voice, image generation, payments, moderation dashboard, and Play Store packaging. These are later milestones. The app currently keeps conversation context in the active browser session only.

## API
`POST /api/chat`
```json
{
  "character": "mika",
  "language": "uz",
  "messages": [
    {"role": "user", "content": "Salom, Mika!"}
  ]
}
```
