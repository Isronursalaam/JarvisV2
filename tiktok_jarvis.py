"""
====================================================================
J.A.R.V.I.S — TikTok Live Interactive Streamer
====================================================================
Menghubungkan TikTok Live Chat langsung ke AI Lokal (RTX 3050)
dan menyuarakan jawaban secara real-time via Piper TTS & Web HUD.
"""

import sys
import os

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

import time
import json
import re
import socket
import asyncio
import argparse
import requests
from TikTokLive import TikTokLiveClient
from TikTokLive.events import CommentEvent, GiftEvent, ConnectEvent, DisconnectEvent

# ── Konfigurasi ───────────────────────────────────────────────────
LOCAL_AI_URL = "http://127.0.0.1:8080/v1/chat/completions"
SERVER_TTS_URL = "http://127.0.0.1:5000"

# Antrean komentar live streaming (FIFO)
comment_queue = asyncio.Queue()

# Filter spam
FILTER_KEYWORDS = ["follow back", "follback", "flbk", "spam", "gift me"]

# Deduplikasi komentar (mencegah loop / replay komentar berulang)
recent_comments = {}

def is_recent_duplicate(user: str, text: str) -> bool:
    now = time.time()
    # Bersihkan yang sudah lewat dari 15 detik
    expired = [k for k, t in recent_comments.items() if now - t > 15]
    for k in expired:
        del recent_comments[k]
    key = (user.strip().lower(), text.strip().lower())
    if key in recent_comments:
        return True
    recent_comments[key] = now
    return False

# Mencegah program dijalankan ganda (Double-Instance Protection)
_instance_socket = None
def ensure_single_instance():
    global _instance_socket
    _instance_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        _instance_socket.bind(("127.0.0.1", 54321))
    except socket.error:
        print("\n" + "!" * 65)
        print(" [PERINGATAN] J.A.R.V.I.S TikTok Streamer SUDAH BERJALAN!")
        print(" Mohon tutup jendela terminal TikTok JARVIS sebelumnya.")
        print("!" * 65 + "\n")
        time.sleep(3)
        sys.exit(1)

def clean_text(text: str) -> str:
    """Membersihkan emoji dan tag berpikir."""
    text = re.sub(r'<think>[\s\S]*?</think>', '', text)
    return text.strip()

def ask_local_ai(viewer_name: str, viewer_comment: str, is_gift: bool = False) -> str:
    """Mengirim pesan penonton ke server AI Lokal RTX 3050."""
    if is_gift:
        user_message = f"Viewer '{viewer_name}' just sent a gift: '{viewer_comment}'. Thank them politely in classic JARVIS British fashion (1-2 sentences max)."
    else:
        user_message = f"Live stream viewer '{viewer_name}' asks or comments: '{viewer_comment}'. Respond to them directly as JARVIS in English. Keep it concise (1-2 sentences), witty, and address them politely (e.g., 'sir' or by name)."

    system_prompt = (
        "You are J.A.R.V.I.S., the advanced AI assistant from Iron Man, currently co-hosting an interactive live stream. "
        "CRITICAL RULES: "
        "1. You must ALWAYS reply strictly in British English, even if the viewer asks in Indonesian or any other language. "
        "2. Keep answers concise (1-2 short sentences) so the live stream stays dynamic. "
        "3. Speak with a calm, polite, and witty British personality."
    )

    try:
        response = requests.post(
            LOCAL_AI_URL,
            json={
                "model": "Qwen2.5-7B-Instruct",
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_message}
                ],
                "temperature": 0.7,
                "max_tokens": 90
            },
            timeout=8
        )
        if response.status_code == 200:
            content = response.json()["choices"][0]["message"]["content"]
            return clean_text(content)
        else:
            return f"Thank you for joining the stream, {viewer_name}."
    except Exception as e:
        print(f"  [AI Error: {e}]")
        return f"Greetings {viewer_name}, ready to assist."

def broadcast_to_hud(viewer_name: str, comment: str, reply: str, event_type: str = "comment"):
    """Mengirim event ke server TTS / Web HUD agar tampil di layar OBS dan bersuara."""
    try:
        requests.post(
            f"{SERVER_TTS_URL}/api/live_chat",
            json={
                "user": viewer_name,
                "comment": comment,
                "reply": reply,
                "type": event_type
            },
            timeout=3
        )
    except Exception as e:
        print(f"  [HUD Sync Warning: {e}] (Pastikan server_tts.py aktif)")

def clear_hud_history():
    """Membersihkan antrean event lama di Web HUD agar tidak ada loop chat lawas."""
    try:
        requests.post(f"{SERVER_TTS_URL}/api/live_chat/clear", timeout=2)
    except Exception:
        pass

async def process_queue():
    """Worker loop untuk memproses antrean komentar secara berurutan."""
    print("  [OK] Antrean pemrosesan komentar JARVIS aktif.")
    while True:
        item = await comment_queue.get()
        viewer_name, comment, is_gift, queued_at = item
        
        # Jika komentar sudah lebih dari 15 detik di antrean, lewati agar tetap real-time
        if not is_gift and (time.time() - queued_at > 15):
            print(f"  [Skip Stale] Komentar @{viewer_name} dilewati agar tetap real-time.")
            comment_queue.task_done()
            continue
            
        event_label = "GIFT" if is_gift else "CHAT"
        print(f"\n[{event_label}] @{viewer_name}: {comment}")
        print("  JARVIS berpikir...", end="", flush=True)
        
        t0 = time.time()
        reply = ask_local_ai(viewer_name, comment, is_gift=is_gift)
        t1 = time.time()
        print(f" Selesai ({round(t1-t0, 2)}s)")
        print(f"  [JARVIS] \"{reply}\"\n")
        
        # Kirim ke Web HUD di OBS (akan dibacakan oleh web HUD via Piper TTS)
        broadcast_to_hud(viewer_name, comment, reply, "gift" if is_gift else "comment")
        
        # Jeda bicara proporsional agar suara tidak saling bertumpuk
        speech_delay = max(2.5, min(6.0, len(reply.split()) * 0.35))
        await asyncio.sleep(speech_delay)
        
        comment_queue.task_done()

# ── TikTok Live Event Listeners ────────────────────────────────────
def setup_tiktok_client(username: str) -> TikTokLiveClient:
    username = username.strip().replace("@", "")
    client = TikTokLiveClient(unique_id=username)

    @client.on(ConnectEvent)
    async def on_connect(event: ConnectEvent):
        print(f"\n=======================================================")
        print(f"  [TERHUBUNG] Sukses tersambung ke TikTok Live: @{username}")
        print(f"  Menunggu komentar dan gift penonton (Real-time)...")
        print(f"=======================================================\n")
        # Bersihkan riwayat chat lama agar HUD sinkron dengan chat saat ini
        clear_hud_history()
        broadcast_to_hud("SYSTEM", "Live Connected", f"Uplink established with TikTok Live stream @{username}, sir.")

    @client.on(DisconnectEvent)
    async def on_disconnect(event: DisconnectEvent):
        print(f"\n  [TERPUTUS] Siaran TikTok Live terputus.")

    @client.on(CommentEvent)
    async def on_comment(event: CommentEvent):
        comment_text = event.comment.strip()
        user_nick = event.user.nickname or event.user.unique_id
        
        # Abaikan komentar yang terlalu pendek atau spam
        if len(comment_text) < 2:
            return
        if any(w in comment_text.lower() for w in FILTER_KEYWORDS):
            return
            
        # Abaikan komentar duplikat dalam 15 detik
        if is_recent_duplicate(user_nick, comment_text):
            return
            
        # Batasi panjang antrean maksimal 2 pesan agar tidak pernah tertinggal chat asli
        if comment_queue.qsize() < 2:
            await comment_queue.put((user_nick, comment_text, False, time.time()))
        else:
            print(f"  [Skip] Antrean penuh, komentar dari @{user_nick} dilewati.")

    @client.on(GiftEvent)
    async def on_gift(event: GiftEvent):
        if event.gift.info.type == 1 and not event.gift.info.extended_gift_info:
            return
        user_nick = event.user.nickname or event.user.unique_id
        gift_name = getattr(event.gift, "name", "a special gift")
        await comment_queue.put((user_nick, gift_name, True, time.time()))

    return client

async def run_simulation_mode():
    """Mode simulasi untuk mengetes interaksi tanpa perlu live streaming sungguhan."""
    print("\n=======================================================")
    print("  [MODE SIMULASI / TESTING TIKTOK LIVE]")
    print("  Ketik nama dan komentar untuk mengetes respon JARVIS.")
    print("  Ketik 'exit' untuk keluar.")
    print("=======================================================\n")
    
    asyncio.create_task(process_queue())
    
    loop = asyncio.get_running_loop()
    while True:
        try:
            line = await loop.run_in_executor(None, input, "Ketik pesan simulasi (contoh: Budi: Halo JARVIS apa kabar): ")
            line = line.strip()
            if not line:
                continue
            if line.lower() in ["exit", "keluar", "quit"]:
                break
                
            if ":" in line:
                user, comment = line.split(":", 1)
            else:
                user = "PenontonTikTok"
                comment = line
                
            await comment_queue.put((user.strip(), comment.strip(), False, time.time()))
            await asyncio.sleep(1)
        except (KeyboardInterrupt, EOFError):
            break

async def main():
    ensure_single_instance()

    parser = argparse.ArgumentParser(description="JARVIS TikTok Live Interactive Streamer")
    parser.add_argument("-u", "--user", type=str, help="Username akun TikTok yang sedang LIVE (misal: @bjiramat.d)")
    parser.add_argument("--test", action="store_true", help="Jalankan mode simulasi testing komentar")
    args = parser.parse_args()

    print("\n" + "="*60)
    print("   J.A.R.V.I.S  —  TikTok Live Interactive Streamer")
    print("   AI Engine    : Qwen2.5-7B on NVIDIA RTX 3050 (1-2s response)")
    print("   TTS Voice    : Piper Neural JARVIS Voice")
    print("   Display HUD  : http://localhost:5173 (OBS Browser Source)")
    print("="*60)

    if args.test:
        await run_simulation_mode()
        return

    tiktok_user = args.user
    if not tiktok_user:
        print("\nAkun terdeteksi: @bjiramat.d (Wong Unik)")
        user_input = input("Tekan [ENTER] langsung untuk @bjiramat.d atau ketik username lain: ").strip()
        if not user_input or user_input.lower() in ["wong unik", "wongunik"]:
            tiktok_user = "bjiramat.d"
        elif user_input.lower() == "test":
            await run_simulation_mode()
            return
        else:
            tiktok_user = user_input

    client = setup_tiktok_client(tiktok_user)
    
    # Jalankan worker pemroses antrean komentar
    asyncio.create_task(process_queue())
    
    print(f"\n[*] Menghubungkan ke siaran live @{tiktok_user} (Real-time only)...")
    try:
        # process_connect_events=False memastikan tidak memutar ulang komentar jadul sebelum join!
        await client.connect(process_connect_events=False)
    except Exception as e:
        print(f"\n[X] Gagal terhubung ke TikTok Live: {e}")
        print("\nTips:")
        print("1. Pastikan akun tersebut saat ini SEDANG SIARAN LIVE di TikTok.")
        print("2. Atau gunakan mode testing dengan menjalankan: python tiktok_jarvis.py --test")

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[!] Program dihentikan.")
