# Stockfish engine (self-hosted, pinned, no CDN)

`npm run setup:engine` copies the single-threaded Stockfish 16 build from the pinned `stockfish` package into this
folder. It runs automatically before `npm run dev` and `npm run build`; the copied files are not committed.

If the files are missing, the app falls back to its built-in negamax engine.
