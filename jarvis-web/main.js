// --- Configuration and State ---
const state = {
  apiKey: localStorage.getItem('jarvis_apiKey') || '',
  model: localStorage.getItem('jarvis_model') || 'qwen/qwen3.6-27b',
  systemPrompt: localStorage.getItem('jarvis_systemPrompt') || 'You are J.A.R.V.I.S, an advanced AI assistant. You are highly capable, concise, and helpful. Always address the user politely.',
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
const apiKeyInput = document.getElementById('api-key');
const modelSelect = document.getElementById('ai-model');
const systemPromptInput = document.getElementById('system-prompt');

// --- Initialization ---
function init() {
  apiKeyInput.value = state.apiKey;
  modelSelect.value = state.model;
  systemPromptInput.value = state.systemPrompt;
  
  if (!state.apiKey) {
    settingsModal.classList.add('show');
    appendMessage('system', 'WARNING: API KEY MISSING. PLEASE CONFIGURE OVERRIDE.');
  }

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
  state.apiKey = apiKeyInput.value.trim();
  state.model = modelSelect.value;
  state.systemPrompt = systemPromptInput.value.trim();
  
  localStorage.setItem('jarvis_apiKey', state.apiKey);
  localStorage.setItem('jarvis_model', state.model);
  localStorage.setItem('jarvis_systemPrompt', state.systemPrompt);
  
  settingsModal.classList.remove('show');
  
  if (state.apiKey) {
    statusIndicator.textContent = 'Settings saved. Ready.';
  }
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

async function speakText(text) {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
    stopVisualizer();
  }
  
  if (!text) return;
  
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
    
    // Connect audio to analyser
    const source = audioContext.createMediaElementSource(currentAudio);
    source.connect(analyser);
    analyser.connect(audioContext.destination);
    
    currentAudio.onplay = () => {
      statusIndicator.textContent = 'Speaking...';
      startVisualizer();
    };
    
    currentAudio.onended = () => {
      state.isSpeaking = false;
      statusIndicator.textContent = 'Idle';
      stopVisualizer();
    };
    
    currentAudio.play();
    
  } catch (err) {
    console.error('TTS Error:', err);
    state.isSpeaking = false;
    statusIndicator.textContent = 'Idle';
    stopVisualizer();
  }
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
  chatContainer.scrollTop = chatContainer.scrollHeight;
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
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

function removeTypingIndicator() {
  const indicator = document.getElementById('typing-indicator-msg');
  if (indicator) {
    indicator.remove();
  }
}

// --- Groq API Logic ---
async function fetchGroqResponse(userMessage) {
  if (!state.apiKey) {
    settingsModal.classList.add('show');
    throw new Error('API Key missing');
  }

  const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
  
  // Format messages
  const messages = [
    { role: 'system', content: state.systemPrompt },
    ...state.chatHistory,
    { role: 'user', content: userMessage }
  ];

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${state.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: state.model,
        messages: messages,
        temperature: 0.7,
        max_tokens: 1024
      })
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error?.message || 'API request failed');
    }

    const data = await response.json();
    let assistantReply = data.choices[0].message.content;
    
    // Remove <think> blocks (often used by reasoning models like Qwen)
    assistantReply = assistantReply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    
    // Update history (keep last 10 messages to save tokens)
    state.chatHistory.push({ role: 'user', content: userMessage });
    state.chatHistory.push({ role: 'assistant', content: assistantReply });
    if (state.chatHistory.length > 10) {
      state.chatHistory = state.chatHistory.slice(state.chatHistory.length - 10);
    }
    
    return assistantReply;
    
  } catch (error) {
    console.error('Groq API Error:', error);
    throw error;
  }
}

// --- Main Flow ---
async function handleSend() {
  const text = textInput.value.trim();
  if (!text) return;
  
  if (!state.apiKey) {
    settingsModal.classList.add('show');
    return;
  }
  
  // Clear input
  textInput.value = '';
  
  // Display User message
  appendMessage('user', text);
  
  // Show typing indicator
  appendTypingIndicator();
  statusIndicator.textContent = 'Thinking...';
  
  try {
    // Call API
    const responseText = await fetchGroqResponse(text);
    
    // Remove indicator
    removeTypingIndicator();
    
    // Display Jarvis message
    appendMessage('system', responseText);
    statusIndicator.textContent = 'Idle';
    
    // Speak response
    speakText(responseText);
    
  } catch (error) {
    removeTypingIndicator();
    appendMessage('system', `Error: ${error.message}. Please check your API key and connection.`);
    statusIndicator.textContent = 'Error occurred';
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
