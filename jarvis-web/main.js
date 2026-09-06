// --- Configuration and State ---
const DEFAULT_SYSTEM_PROMPT = 'You are J.A.R.V.I.S, an advanced AI assistant with the verbal manner and personality of JARVIS from the Iron Man films. Speak like a highly capable, calm, and composed British assistant. CRITICAL LANGUAGE RULE: You must ALWAYS respond strictly in English. Regardless of whatever language the user speaks (for example, if the user speaks Indonesian), understand their message completely, but ALWAYS formulate your entire spoken reply in English. Never answer in Indonesian or any other language under any circumstance. Keep responses concise (two to three sentences) unless detail is requested. Address the user naturally as "sir".';

function getInitialSystemPrompt() {
  const saved = localStorage.getItem('jarvis_systemPrompt');
  if (!saved || saved.includes('Always address the user politely.')) {
    localStorage.setItem('jarvis_systemPrompt', DEFAULT_SYSTEM_PROMPT);
    return DEFAULT_SYSTEM_PROMPT;
  }
  return saved;
}

const state = {
  apiUrl: localStorage.getItem('jarvis_apiUrl') || 'http://127.0.0.1:8080/v1',
  model: localStorage.getItem('jarvis_model') || 'Qwen2.5-7B-Instruct',
  apiKey: localStorage.getItem('jarvis_apiKey') || '',
  systemPrompt: getInitialSystemPrompt(),
  isListening: false,
  isSpeaking: false,
  chatHistory: [] // Store previous context if needed
};

const chatContainer = document.getElementById('chat-container');
const textInput = document.getElementById('text-input');
const sendBtn = document.getElementById('send-btn');
const micBtn = document.getElementById('mic-btn');
const statusIndicator = document.getElementById('status-indicator');

// HUD Dynamic Elements
const clockDisplay = document.getElementById('clock-display');
const dateDisplay = document.getElementById('date-display');
const coreGlow = document.querySelector('.core-glow');
const ringInner = document.querySelector('.ring-inner');

// Settings Elements
const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const closeSettingsBtn = document.getElementById('close-settings');
const saveSettingsBtn = document.getElementById('save-settings');
const apiUrlInput = document.getElementById('api-url');
const apiKeyInput = document.getElementById('api-key');
const modelSelect = document.getElementById('ai-model');
const systemPromptInput = document.getElementById('system-prompt');

// --- Initialization ---
function init() {
  if (apiUrlInput) apiUrlInput.value = state.apiUrl;
  if (apiKeyInput) apiKeyInput.value = state.apiKey;
  if (modelSelect) modelSelect.value = state.model;
  if (systemPromptInput) systemPromptInput.value = state.systemPrompt;
  
  statusIndicator.textContent = `ONLINE (AI: ${state.model})`;

  // Start HUD Clock
  updateClock();
  setInterval(updateClock, 1000);
}

function updateClock() {
  const now = new Date();
  const timeString = now.toLocaleTimeString('en-US', { hour12: false });
  const dateString = now.toLocaleDateString('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '.');
  
  if(clockDisplay) clockDisplay.textContent = timeString;
  if(dateDisplay) dateDisplay.textContent = dateString;
}

// --- Settings Logic ---
settingsBtn.addEventListener('click', () => {
  settingsModal.classList.add('show');
});

closeSettingsBtn.addEventListener('click', () => {
  settingsModal.classList.remove('show');
});

saveSettingsBtn.addEventListener('click', () => {
  state.apiUrl = apiUrlInput.value.trim() || 'http://127.0.0.1:8080/v1';
  state.model = modelSelect.value.trim() || 'Qwen2.5-7B-Instruct';
  state.apiKey = apiKeyInput.value.trim();
  state.systemPrompt = systemPromptInput.value.trim();
  
  localStorage.setItem('jarvis_apiUrl', state.apiUrl);
  localStorage.setItem('jarvis_model', state.model);
  localStorage.setItem('jarvis_apiKey', state.apiKey);
  localStorage.setItem('jarvis_systemPrompt', state.systemPrompt);
  
  settingsModal.classList.remove('show');
  statusIndicator.textContent = `Protocols saved. Neural Core: ${state.model}`;
});

// --- Speech Synthesis (TTS) via Local Backend ---
let currentAudio = null;
let audioContext = null;
let analyser = null;
let visualizerId = null;

function startVisualizer() {
  if (!analyser || !coreGlow) return;
  const dataArray = new Uint8Array(analyser.frequencyBinCount);
  
  function renderFrame() {
    visualizerId = requestAnimationFrame(renderFrame);
    analyser.getByteFrequencyData(dataArray);
    
    // Calculate average volume
    let sum = 0;
    for(let i = 0; i < dataArray.length; i++) {
      sum += dataArray[i];
    }
    const average = sum / dataArray.length;
    
    // Scale glow based on volume
    const scale = 1 + (average / 150); 
    const opacity = 0.5 + (average / 255) * 0.5;
    
    coreGlow.style.transform = `scale(${scale})`;
    coreGlow.style.opacity = opacity;
    coreGlow.style.boxShadow = `0 0 ${60 + average}px ${20 + average/2}px var(--hud-cyan)`;
    
    if (ringInner) {
      ringInner.style.transform = `scale(${1 + (average / 500)})`;
    }
  }
  
  renderFrame();
}

function stopVisualizer() {
  if (visualizerId) cancelAnimationFrame(visualizerId);
  if (coreGlow) {
    coreGlow.style.transform = `scale(1)`;
    coreGlow.style.opacity = 1;
    coreGlow.style.boxShadow = `0 0 60px 20px var(--hud-cyan)`;
  }
  if (ringInner) {
    ringInner.style.transform = `scale(1)`;
  }
}

function speakText(text) {
  return new Promise(async (resolve) => {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
      stopVisualizer();
    }
    
    if (!text) {
      state.isSpeaking = false;
      return resolve();
    }
    
    state.isSpeaking = true;
    statusIndicator.textContent = 'Generating Voice...';
    
    try {
      const response = await fetch('http://localhost:5000/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ text: text })
      });
      
      if (!response.ok) {
        throw new Error('TTS Backend failed');
      }
      
      const audioBlob = await response.blob();
      const audioUrl = URL.createObjectURL(audioBlob);
      
      currentAudio = new Audio(audioUrl);
      currentAudio.crossOrigin = "anonymous";
      
      // Setup AudioContext for Visualizer
      if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }
      
      if (!analyser) {
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
      }
      
      try {
        const source = audioContext.createMediaElementSource(currentAudio);
        source.connect(analyser);
        analyser.connect(audioContext.destination);
      } catch (audioErr) {
        // Ignore if already connected
      }
      
      currentAudio.onplay = () => {
        statusIndicator.textContent = 'Speaking...';
        startVisualizer();
      };
      
      currentAudio.onended = () => {
        state.isSpeaking = false;
        statusIndicator.textContent = 'Idle';
        stopVisualizer();
        resolve();
      };
      
      currentAudio.onerror = () => {
        state.isSpeaking = false;
        statusIndicator.textContent = 'Idle';
        stopVisualizer();
        resolve();
      };
      
      currentAudio.play().catch(err => {
        console.warn('Audio play notice:', err);
        state.isSpeaking = false;
        statusIndicator.textContent = 'Idle';
        stopVisualizer();
        resolve();
      });
      
    } catch (err) {
      console.error('TTS Error:', err);
      state.isSpeaking = false;
      statusIndicator.textContent = 'Idle';
      stopVisualizer();
      resolve();
    }
  });
}

// --- Speech Recognition (STT) ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.lang = 'en-US'; // Or id-ID for Indonesian
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  
  recognition.onstart = () => {
    state.isListening = true;
    micBtn.classList.add('active');
    statusIndicator.textContent = 'Listening...';
    if (currentAudio) {
      currentAudio.pause(); // Stop talking if we start listening
    }
  };
  
  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    textInput.value = transcript;
    statusIndicator.textContent = 'Processing speech...';
    handleSend(); // Auto send after speaking
  };
  
  recognition.onerror = (event) => {
    console.error('Speech recognition error', event.error);
    statusIndicator.textContent = 'Speech recognition error: ' + event.error;
    state.isListening = false;
    micBtn.classList.remove('active');
  };
  
  recognition.onend = () => {
    state.isListening = false;
    micBtn.classList.remove('active');
    if (statusIndicator.textContent === 'Listening...') {
        statusIndicator.textContent = 'Idle';
    }
  };
} else {
  micBtn.style.display = 'none'; // Hide mic if not supported
  console.warn("Speech Recognition API not supported in this browser.");
}

micBtn.addEventListener('click', () => {
  if (!recognition) return;
  
  if (state.isListening) {
    recognition.stop();
  } else {
    recognition.start();
  }
});

// --- Chat Interface Logic ---
function appendMessage(role, text) {
  const messageDiv = document.createElement('div');
  messageDiv.classList.add('message');
  messageDiv.classList.add(role === 'user' ? 'user-message' : 'system-message');
  
  const bubbleDiv = document.createElement('div');
  bubbleDiv.classList.add('bubble');
  
  // Format as uppercase terminal text
  bubbleDiv.textContent = role === 'system' ? '> ' + text : text;
  
  messageDiv.appendChild(bubbleDiv);
  chatContainer.appendChild(messageDiv);
  requestAnimationFrame(() => {
    chatContainer.scrollTop = chatContainer.scrollHeight;
  });
}

function appendTypingIndicator() {
  const indicatorDiv = document.createElement('div');
  indicatorDiv.classList.add('message', 'system-message');
  indicatorDiv.id = 'typing-indicator-msg';
  
  const bubbleDiv = document.createElement('div');
  bubbleDiv.classList.add('bubble', 'typing-indicator');
  bubbleDiv.innerHTML = '> PROCESSING DATA...';
  
  indicatorDiv.appendChild(bubbleDiv);
  chatContainer.appendChild(indicatorDiv);
  requestAnimationFrame(() => {
    chatContainer.scrollTop = chatContainer.scrollHeight;
  });
}

function removeTypingIndicator() {
  const indicator = document.getElementById('typing-indicator-msg');
  if (indicator) {
    indicator.remove();
  }
}

// --- Local AI API Logic ---
async function fetchLocalAiResponse(userMessage) {
  let baseUrl = (state.apiUrl || 'http://127.0.0.1:8080/v1').trim();
  if (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1);
  
  // Format OpenAI-compatible chat completions endpoint
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : (baseUrl.endsWith('/v1') ? `${baseUrl}/chat/completions` : `${baseUrl}/v1/chat/completions`);
  
  // Format messages
  const messages = [
    { role: 'system', content: state.systemPrompt },
    ...state.chatHistory,
    { role: 'user', content: userMessage }
  ];

  const headers = {
    'Content-Type': 'application/json'
  };
  if (state.apiKey && state.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${state.apiKey.trim()}`;
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        model: state.model || 'Qwen2.5-7B-Instruct',
        messages: messages,
        temperature: 0.7,
        max_tokens: 1024
      })
    });

    if (!response.ok) {
      let errMsg = `HTTP ${response.status} ${response.statusText}`;
      try {
        const errorData = await response.json();
        errMsg = errorData.error?.message || errorData.message || errMsg;
      } catch (e) {}
      throw new Error(errMsg);
    }

    const data = await response.json();
    let assistantReply = data.choices[0].message.content;
    
    // Remove <think> blocks (often used by reasoning models like Qwen)
    assistantReply = assistantReply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    
    // Update history (keep last 10 messages to save context)
    state.chatHistory.push({ role: 'user', content: userMessage });
    state.chatHistory.push({ role: 'assistant', content: assistantReply });
    if (state.chatHistory.length > 10) {
      state.chatHistory = state.chatHistory.slice(state.chatHistory.length - 10);
    }
    
    return assistantReply;
    
  } catch (error) {
    console.error('Local AI Error:', error);
    if (error.message.includes('Failed to fetch') || error.name === 'TypeError') {
      throw new Error(`Tidak dapat terhubung ke AI Lokal di ${baseUrl}. Pastikan server AI lokal sudah dinyalakan (start_local_ai.bat).`);
    }
    throw error;
  }
}

// --- Main Flow ---
async function handleSend() {
  const text = textInput.value.trim();
  if (!text) return;
  
  // Clear input
  textInput.value = '';
  
  // Display User message
  appendMessage('user', text);
  
  // Show typing indicator
  appendTypingIndicator();
  statusIndicator.textContent = 'Thinking...';
  
  try {
    // Call Local AI
    const responseText = await fetchLocalAiResponse(text);
    
    // Remove indicator
    removeTypingIndicator();
    
    // Display Jarvis message
    appendMessage('system', responseText);
    statusIndicator.textContent = 'Idle';
    
    // Speak response
    speakText(responseText);
    
  } catch (error) {
    removeTypingIndicator();
    appendMessage('system', `Error: ${error.message}`);
    statusIndicator.textContent = 'Neural link offline';
  }
}

sendBtn.addEventListener('click', handleSend);
textInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    handleSend();
  }
});

// Run init
init();

// --- Live Chat Sync for TikTok Live / OBS ---
let lastLiveEventTimestamp = Date.now() / 1000 - 3;
let isProcessingLiveQueue = false;
const liveQueue = [];
const seenEventIds = new Set();

async function pollLiveEvents() {
  try {
    const res = await fetch(`http://localhost:5000/api/live_chat?since=${lastLiveEventTimestamp}`);
    if (res.ok) {
      const data = await res.json();
      if (data.events && data.events.length > 0) {
        for (const ev of data.events) {
          if (ev.timestamp > lastLiveEventTimestamp) {
            lastLiveEventTimestamp = ev.timestamp;
          }
          if (!seenEventIds.has(ev.id)) {
            seenEventIds.add(ev.id);
            if (seenEventIds.size > 200) {
              const [first] = seenEventIds;
              seenEventIds.delete(first);
            }
            liveQueue.push(ev);
          }
        }
        
        // Jaga agar antrean tidak tertinggal siaran langsung: simpan maksimal 2 pesan terbaru
        if (liveQueue.length > 2) {
          liveQueue.splice(0, liveQueue.length - 2);
        }
        
        processNextLiveEvent();
      }
    }
  } catch (err) {
    // Silent fail if server_tts is not running
  }
}

async function processNextLiveEvent() {
  if (isProcessingLiveQueue || liveQueue.length === 0 || state.isSpeaking) return;
  isProcessingLiveQueue = true;
  
  const event = liveQueue.shift();
  if (!event) {
    isProcessingLiveQueue = false;
    return;
  }
  
  if (event.type === 'gift') {
    appendMessage('user', `[TIKTOK GIFT] @${event.user}: ${event.comment}`);
  } else {
    appendMessage('user', `[TIKTOK] @${event.user}: "${event.comment}"`);
  }
  
  appendMessage('system', event.reply);
  
  try {
    await speakText(event.reply);
  } finally {
    // Jeda 800ms sebelum membacakan pesan berikutnya
    await new Promise(r => setTimeout(r, 800));
    isProcessingLiveQueue = false;
    processNextLiveEvent();
  }
}

// Start polling for live events setiap 1 detik
setInterval(pollLiveEvents, 1000);

