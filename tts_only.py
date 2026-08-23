import os
import subprocess
import wave
import pyaudio

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PIPER_EXE = os.path.join(SCRIPT_DIR, "piper", "piper.exe")
VOICE_MODEL = os.path.join(SCRIPT_DIR, "voice", "jarvis-medium.onnx")
VOICE_CONFIG = os.path.join(SCRIPT_DIR, "voice", "jarvis-medium.onnx.json")

def speak_and_save(text, output_file="output.wav"):
    print(f"\nMembuat suara untuk: '{text}'...")
    
    # Menjalankan mesin Piper TTS untuk membuat file WAV
    result = subprocess.run(
        [
            PIPER_EXE,
            "--model", VOICE_MODEL,
            "--config", VOICE_CONFIG,
            "--output_file", output_file,
            "--sentence_silence", "0.2"
        ],
        input=text.encode("utf-8"),
        capture_output=True,
        timeout=30
    )

    if result.returncode != 0:
        print(f"Error: {result.stderr.decode()}")
        return

    print(f"Berhasil! Suara disimpan di file: {output_file}")

    # (Opsional) Memutar suara langsung
    print("Memutar suara...")
    try:
        pa = pyaudio.PyAudio()
        with wave.open(output_file, "rb") as wf:
            stream = pa.open(
                format=pa.get_format_from_width(wf.getsampwidth()),
                channels=wf.getnchannels(),
                rate=wf.getframerate(),
                output=True
            )
            chunk = wf.readframes(4096)
            while chunk:
                stream.write(chunk)
                chunk = wf.readframes(4096)
            stream.stop_stream()
            stream.close()
        pa.terminate()
    except Exception as e:
        print(f"Gagal memutar suara (suara tetap tersimpan): {e}")

if __name__ == "__main__":
    print("=== JARVIS Text-to-Speech Only ===")
    print("Ketik 'exit' untuk keluar.\n")
    
    while True:
        teks = input("Masukkan teks bahasa Inggris: ")
        if teks.lower().strip() == 'exit':
            break
        
        if teks.strip():
            speak_and_save(teks, "jarvis_voice.wav")
