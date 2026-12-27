const $ = id => document.getElementById(id);
const WELCOME = "Hi! Ask about something specific said in this video.";
let tab, videoId, history = [], busy = false;

function scrollDown() { $("chat").scrollTop = $("chat").scrollHeight; }

function show({ role, text, times = [] }) {
  const box = document.createElement("div");
  box.className = `msg ${role}`;
  box.textContent = text;
  if (times.length) box.append(document.createElement("br"));
  for (const t of times) {
    const b = document.createElement("button");
    b.className = "time";
    b.textContent = `▶ ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
    b.onclick = () => chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: s => { document.querySelector("video").currentTime = s; },
      args: [t]
    });
    box.append(b);
  }
  $("chat").append(box);
  scrollDown();
  return box;
}

function add(message) {
  show(message);  // display first, so a storage problem can't hide it
  history.push(message);
  chrome.storage?.session.set({ [videoId]: history });
}

function showThinking() {
  const box = show({ role: "bot", text: "" });
  const label = document.createElement("span");
  label.textContent = " Thinking";
  for (let i = 0; i < 3; i++) {
    const dot = document.createElement("span");
    dot.className = "dot";
    box.append(dot);
  }
  box.append(label);
  let seconds = 0;
  const timer = setInterval(() => label.textContent = ` Thinking ${++seconds}s`, 1000);
  return () => { clearInterval(timer); box.remove(); };
}

async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  videoId = new URL(tab.url).searchParams.get("v");
  if (!videoId) {
    $("q").disabled = $("send").disabled = true;
    return show({ role: "error", text: "Open a YouTube video, then click the extension again." });
  }
  show({ role: "bot", text: WELCOME });
  const saved = await chrome.storage?.session.get(videoId);
  history = saved?.[videoId] || [];
  history.forEach(show);
}

$("clear").onclick = () => {
  if (busy) return;
  history = [];
  if (videoId) chrome.storage?.session.remove(videoId);
  $("chat").replaceChildren();
  show({ role: "bot", text: WELCOME });
};

$("form").onsubmit = async e => {
  e.preventDefault();
  const question = $("q").value.trim();
  if (!question || !videoId || busy) return;

  busy = true;
  $("send").disabled = true;
  $("q").value = "";
  add({ role: "user", text: question });
  const stopThinking = showThinking();

  try {
    const res = await fetch("http://127.0.0.1:8000/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ video_id: videoId, question }),
      signal: AbortSignal.timeout(60000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `Server error ${res.status}. Check the terminal.`);
    add({ role: "bot", text: data.answer || "The model returned an empty answer.", times: data.times });
  } catch (err) {
    const text = err.name === "TimeoutError" ? "No reply after 60 seconds. Check the terminal."
      : err.message === "Failed to fetch" ? "Can't reach the server. Is uvicorn running?"
      : err.message;
    add({ role: "error", text });
  } finally {
    stopThinking();
    busy = false;
    $("send").disabled = false;
    $("q").focus();
    scrollDown();
  }
};

init().catch(err => show({ role: "error", text: err.message }));