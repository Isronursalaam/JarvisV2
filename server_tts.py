from flask import Flask, request, send_file, jsonify
from flask_cors import CORS
import os
import subprocess
import tempfile
import uuid
import time

app = Flask(__name__)
CORS(app)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PIPER_EXE    = os.path.join(SCRIPT_DIR, "piper", "piper.exe")
VOICE_MODEL  = os.path.join(SCRIPT_DIR, "voice", "jarvis-medium.onnx")
VOICE_CONFIG = os.path.join(SCRIPT_DIR, "voice", "jarvis-medium.onnx.json")

USE_PIPER = os.path.exists(PIPER_EXE) and os.path.exists(VOICE_MODEL)

# Ensure temp directory exists
TEMP_DIR = os.path.join(SCRIPT_DIR, "temp_audio")
os.makedirs(TEMP_DIR, exist_ok=True)

@app.route('/tts', methods=['POST'])
def tts():
    if not USE_PIPER:
        return jsonify({"error": "Piper executable or voice model not found"}), 500
        
    data = request.json
    text = data.get('text', '')
    
    if not text:
        return jsonify({"error": "No text provided"}), 400

    filename = f"{uuid.uuid4()}.wav"
    output_path = os.path.join(TEMP_DIR, filename)

    try:
        # Run piper
        result = subprocess.run(
            [
                PIPER_EXE,
                "--model", VOICE_MODEL,
                "--config", VOICE_CONFIG,
                "--output_file", output_path,
                "--sentence_silence", "0.2"
            ],
            input=text.encode("utf-8"),
            capture_output=True,
            timeout=30
        )

        if result.returncode != 0:
            return jsonify({"error": f"Piper failed: {result.stderr.decode()}"}), 500

        # Send the file back to the client
        return send_file(output_path, mimetype="audio/wav")

    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Live events queue for OBS / Web HUD integration
live_events = []

@app.route('/api/live_chat/clear', methods=['POST', 'GET'])
def api_live_chat_clear():
    global live_events
    live_events = []
    return jsonify({"status": "cleared"})

@app.route('/api/live_chat', methods=['GET', 'POST'])
def api_live_chat():
    global live_events
    if request.method == 'POST':
        data = request.json or {}
        event_id = data.get("id") or str(uuid.uuid4())
        user = data.get("user", "Viewer")
        comment = data.get("comment", "")
        reply = data.get("reply", "")
        event_type = data.get("type", "comment")
        
        # Deduplication: cek apakah komentar sama sudah masuk dalam 10 detik terakhir
        now = time.time()
        is_duplicate = any(
            e["user"] == user and e["comment"] == comment and (now - e["timestamp"] < 10)
            for e in live_events
        )
        if is_duplicate:
            return jsonify({"status": "duplicate_ignored"})

        event = {
            "id": event_id,
            "timestamp": now,
            "user": user,
            "comment": comment,
            "reply": reply,
            "type": event_type
        }
        live_events.append(event)
        if len(live_events) > 30:
            live_events = live_events[-30:]
        return jsonify({"status": "ok", "event": event})
    
    since = float(request.args.get('since', 0))
    new_events = [e for e in live_events if e["timestamp"] > since]
    return jsonify({"events": new_events})

if __name__ == '__main__':
    print("Starting Piper TTS Server on port 5000...")
    app.run(port=5000)
