#!/usr/bin/env python3
"""Voice and assemble the /ai-work videos from the frames tools/video/frames.js wrote. Dev only (tools/ is not deployed).

  VOICE_PY=<python with kokoro-onnx> python3 tools/video/assemble.py <frames dir> [--version 1]

Each frame's line is voiced on its own with Kokoro (voice af_heart, normal speed), so each scene lasts exactly as long as
its line plus a short pause, and the captions are timed from the measured audio. Stills with fades: no screen motion.
Writes assets/video/ai-work-<item>-v<N>.mp4, the matching .vtt captions and a .jpg poster (the first frame).
"""
import json, os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TTS = os.path.expanduser('~/.cache/hyperframes/tts')
VOICE, SPEED, PAD, FADE = 'af_heart', 1.0, 0.35, 0.25
SAY = {'n8n': 'n eight n'}  # pronunciation map: the spoken form differs from the shown text only by these
TARGETS = {'lead-scoring': (90, 5_000_000), 'morning-checks': (66, 4_000_000)}  # seconds, bytes (plan revision 7)


def run(*cmd):
    subprocess.run(cmd, check=True, capture_output=True)


def dur(path):
    return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
                                capture_output=True, text=True, check=True).stdout)


def stamp(t):
    h, r = divmod(t, 3600)
    m, s = divmod(r, 60)
    return '%02d:%02d:%06.3f' % (h, m, s)


def spoken(text):
    for a, b in SAY.items():
        text = text.replace(a, b)
    return text


def build(item, frames_dir, version, voice_py):
    frames = json.load(open(os.path.join(frames_dir, 'frames.json'), encoding='utf-8'))
    out_dir = os.path.join(ROOT, 'assets/video')
    os.makedirs(out_dir, exist_ok=True)
    stem = 'ai-work-%s-v%d' % (item, version)
    tmp = tempfile.mkdtemp(prefix='owvid-')
    segs, cues, t = [], [], 0.0
    for i, f in enumerate(frames):
        wav = os.path.join(tmp, '%02d.wav' % i)
        run(voice_py, os.path.join(TTS, 'synth-v4.py'), os.path.join(TTS, 'models/kokoro-v1.0.onnx'),
            os.path.join(TTS, 'voices/voices-v1.0.bin'), spoken(f['voice']), VOICE, str(SPEED), wav)
        d = dur(wav)
        total = d + 2 * PAD
        seg = os.path.join(tmp, '%02d.mp4' % i)
        run('ffmpeg', '-y', '-loop', '1', '-framerate', '25', '-i', os.path.join(frames_dir, f['file']), '-i', wav,
            '-filter_complex', '[1:a]adelay=%d:all=1,apad=whole_dur=%.3f[a];[0:v]fade=in:st=0:d=%.2f,fade=out:st=%.3f:d=%.2f,format=yuv420p[v]' % (
                PAD * 1000, total, FADE, total - FADE, FADE),
            '-map', '[v]', '-map', '[a]', '-t', '%.3f' % total, '-c:v', 'libx264', '-tune', 'stillimage', '-crf', '28', '-preset', 'slow',
            '-r', '25', '-c:a', 'aac', '-b:a', '64k', '-ar', '24000', '-ac', '1', seg)
        segs.append(seg)
        cues.append((t + PAD, t + PAD + d, f['voice']))
        t += total
    lst = os.path.join(tmp, 'list.txt')
    open(lst, 'w').write(''.join("file '%s'\n" % s for s in segs))
    mp4 = os.path.join(out_dir, stem + '.mp4')
    run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', mp4)
    vtt = 'WEBVTT\n\n' + '\n'.join('%d\n%s --> %s\n%s\n' % (n, stamp(a), stamp(b), text) for n, (a, b, text) in enumerate(cues, 1))
    open(os.path.join(out_dir, stem + '.vtt'), 'w', encoding='utf-8').write(vtt)
    run('ffmpeg', '-y', '-i', os.path.join(frames_dir, frames[0]['file']), '-q:v', '4', os.path.join(out_dir, stem + '.jpg'))
    seconds, size = dur(mp4), os.path.getsize(mp4)
    max_s, max_b = TARGETS[item]
    ok = seconds <= max_s and size <= max_b
    print('%s: %.1f s, %d bytes, %d frames%s' % (stem, seconds, size, len(frames), '' if ok else '  OVER TARGET (%d s, %d bytes)' % (max_s, max_b)))
    return ok


def main():
    frames_root = sys.argv[1]
    version = int(sys.argv[sys.argv.index('--version') + 1]) if '--version' in sys.argv else 1
    voice_py = os.environ.get('VOICE_PY')
    if not voice_py:
        sys.exit('set VOICE_PY to a Python that has kokoro-onnx and soundfile')
    ok = all([build(item, os.path.join(frames_root, item), version, voice_py) for item in ('lead-scoring', 'morning-checks')])
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
