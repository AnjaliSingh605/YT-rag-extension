# Ask this video

A Chrome extension that answers questions about a YouTube video using its captions.

![Screenshot](screenshot.png)

## How it works
The extension sends the video ID and your question to a local FastAPI server.
The server splits the transcript into chunks, finds relevant ones with BM25
keyword search, and sends them to an LLM on Groq through a LangChain chain.
Answers come with timestamps of the retrieved sections.

## Setup
You need Python, Chrome and a [Groq API key](https://console.groq.com/keys).

1. Clone this repository.
2. Create `backend/.env` containing `GROQ_API_KEY=your_key`
3. Start the server:
   ```
   cd backend
   python -m pip install -r requirements.txt
   python -m uvicorn app:app --port 8000
   ```
4. Open `chrome://extensions`, turn on Developer mode, click Load unpacked
   and select the `extension` folder.
5. Open a YouTube video and click the extension.

## Limitations
- Needs English or Hindi captions.
- Works on `youtube.com/watch` links, not Shorts.
- Keyword search can miss reworded questions.
- Summaries are incomplete, since only a few chunks are read.
- No conversation memory.
- The server runs locally.