# AURA

A full-screen audio visualizer. Feed it your microphone, drop in a track, or play a quiet
generated ambient pulse, then watch it as **Bars**, **Orbit**, or **Wave** in one of four
themes: **Aurora**, **Ember**, **Tide**, **Frost**. The dock fades out after a moment of
stillness so the visuals get the whole screen.

Built with TanStack Start, React 19, Tailwind CSS v4, Web Audio, and a 2D canvas renderer.

## Run it

```sh
npm install
npm run dev        # http://localhost:8080
npm run build      # production build
npm run typecheck
npm test
```

## Inputs

- **Microphone**: visualizes the room (nothing is recorded or sent anywhere).
- **Upload / drop a file**: mp3, wav, ogg, flac, m4a, aac, webm. Play/pause, seek, loops.
- **Ambient**: a generated drone, handy for trying things out.

## Keyboard shortcuts

| Key          | Action                                       |
| ------------ | -------------------------------------------- |
| `Space`      | Play / pause (file or ambient pulse)         |
| `F`          | Toggle fullscreen                            |
| `1` `2` `3`  | Bars / Orbit / Wave                          |
| `[` `]`      | Sensitivity down / up                        |
| **Hold `V`** | Push-to-talk with the voice assistant        |
| `M`          | Mute / unmute the assistant's spoken replies |

## Voice assistant

Hold **V** (or press and hold the ✦ talk button in the dock), say what you want, and release.
A live caption shows what AURA hears. On touch screens, a quick tap on the talk button
latches listening on; tap again to send.

Things you can say:

- "Orbit", "switch to bars", "waveform"
- "Ember theme", "make it icy", "ocean colors"
- "More sensitive", "less sensitive", "sensitivity 1.5", "max sensitivity"
- "Fullscreen", "exit fullscreen", "pause", "play"
- "Use the microphone", "start the ambient pulse"

The reply shows as a caption above the dock (it fades like the dock does) and is spoken
aloud with the browser's speech synthesis. Toggle speech in the assistant settings or press
**M**.

### Smarter replies with Grok (optional)

Open the assistant settings (the sliders icon next to the talk button) and paste your own
[xAI API key](https://console.x.ai). With a key, each request goes to xAI's chat completions
API (`https://api.x.ai/v1/chat/completions`, default model `grok-4.7`, which you can change in
settings) along with:

- what you said, plus the last few turns of this session's conversation, and
- the current app state (mode, theme, sensitivity, input source, playing or paused,
  fullscreen, track name) and a compact summary of the live audio: overall level,
  bass/mid/treble energy, a rough character label (bass-heavy, bright…), energy trend, and a
  rough tempo estimate.

Grok answers in strict JSON (a structured-output schema): a short spoken reply plus optional
actions (`setMode`, `setTheme`, `setSensitivity`, `toggleFullscreen`, `play`, `pause`,
`setSource`). AURA applies them through the same code paths as the dock. Grok confirms what
it understood, explains what it changed and why ("it's bass-heavy, so I switched to Bars"),
and asks a clarifying question when a request is ambiguous.

Without a key, a built-in offline parser handles the basic commands above and gives a brief
spoken confirmation.

**Key privacy.** Your key is stored **only in this browser's `localStorage`** (under
`aura-xai-key`) and is sent **only** in the `Authorization` header of requests from your
browser straight to `api.x.ai`. It is never sent to AURA's server, never logged, and never
bundled into the app. Use **Remove** in settings to delete it. Calls are billed to your xAI
account. Anyone with access to this browser profile (or a malicious extension) could read
`localStorage`, so use a key you can revoke, and don't use this on shared machines.

Direct browser calls work because xAI's API answers CORS preflights with
`Access-Control-Allow-Origin: *` (checked September 2026).

Errors are explained in the caption: missing or invalid key, unknown model, rate limit or
out of credits, network failure, and timeouts. If Grok is unreachable, simple commands still
go through the offline parser.

### Browser support

| Feature                    | Chrome / Edge | Safari (macOS, iOS) | Firefox                                   |
| -------------------------- | ------------- | ------------------- | ----------------------------------------- |
| Visualizer                 | ✅            | ✅                  | ✅                                        |
| Voice input (push-to-talk) | ✅            | ✅                  | ❌ (talk button disabled, with a tooltip) |
| Spoken replies             | ✅            | ✅                  | ✅                                        |

Speech recognition uses the Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`).
In Chrome and Edge the audio is transcribed by the browser vendor's cloud speech service, so
it needs a network connection. Voice input needs a secure context (https or localhost) and
microphone permission.

**Microphone sharing.** Speech recognition opens its own capture inside the browser; it does
not touch the visualizer's microphone stream, so the **Microphone** input keeps running (and
visualizes your voice) while you talk. While you hold the talk key, a playing track or the
ambient pulse is ducked so recognition hears you rather than the speakers; the visuals are
unaffected because the analyser sits before the output volume. If a platform ends or mutes
the visualizer's mic while recognition runs (some mobile browsers do), AURA restarts it when
you release the key.
