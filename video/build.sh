#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
python3 render.py
mkdir -p clips
# Scene durations = narration + 0.6s gap
declare -A DUR=( [1]=8.0 [2]=9.88 [3]=9.04 [5]=18.0 [6]=11.84 )
for i in 1 2 3 5 6; do
  ffmpeg -y -v error -loop 1 -i frames/scene${i}.png -t ${DUR[$i]} -vf "zoompan=z='min(1+0.0009*on,1.06)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1920x1080:fps=30,format=yuv420p" -c:v libx264 -preset medium clips/scene${i}.mp4
done
# Eval scene: bar animation frames at 25fps over first 3s, then hold
ffmpeg -y -v error -framerate 8 -i frames/eval_%02d.png -vf "fps=30,format=yuv420p" -c:v libx264 -preset medium clips/eval_anim.mp4
ffmpeg -y -v error -i clips/eval_anim.mp4 -loop 1 -i frames/eval_24.png -filter_complex "[1]trim=0:18.8,setpts=PTS-STARTPTS,fps=30,format=yuv420p[hold];[0][hold]concat=n=2:v=1:a=0" -c:v libx264 -preset medium clips/scene4.mp4
# Concat video
printf "file 'scene1.mp4'\nfile 'scene2.mp4'\nfile 'scene3.mp4'\nfile 'scene4.mp4'\nfile 'scene5.mp4'\nfile 'scene6.mp4'\n" > clips/list.txt
ffmpeg -y -v error -f concat -safe 0 -i clips/list.txt -c copy clips/video_nocap.mp4
# Narration with gaps
for i in 1 2 3 4 5 6; do ffmpeg -y -v error -i audio/scene${i}.mp3 -af "apad=pad_dur=0.6" clips/voice${i}.wav; done
printf "file 'voice1.wav'\nfile 'voice2.wav'\nfile 'voice3.wav'\nfile 'voice4.wav'\nfile 'voice5.wav'\nfile 'voice6.wav'\n" > clips/vlist.txt
ffmpeg -y -v error -f concat -safe 0 -i clips/vlist.txt -c copy clips/voice.wav
# Music pad bed + block hit at scene 2 start (8.0s)
ffmpeg -y -v error -f lavfi -i "sine=frequency=110:duration=90" -f lavfi -i "sine=frequency=164.81:duration=90" -f lavfi -i "sine=frequency=220:duration=90" -f lavfi -i "anoisesrc=d=0.35:c=pink:a=0.5" -filter_complex "[0][1][2]amix=inputs=3:duration=first,volume=0.05,tremolo=f=0.4:d=0.3[pad];[3]highpass=f=800,volume=0.5,adelay=8000|8000[hit];[pad][hit]amix=inputs=2:duration=first" clips/bed.wav
# Final: burn captions, mix voice + bed, loudnorm
ffmpeg -y -v error -i clips/video_nocap.mp4 -i clips/voice.wav -i clips/bed.wav -filter_complex "[0]subtitles=captions.srt:force_style='FontName=DejaVu Sans,FontSize=22,PrimaryColour=&HFFFFFF,BackColour=&H90000000,BorderStyle=4,Alignment=2,MarginV=36'[v];[1][2]amix=inputs=2:duration=first:weights=1 0.6,loudnorm=I=-16:TP=-1.5:LRA=11[a]" -map "[v]" -map "[a]" -c:v libx264 -preset medium -c:a aac -b:a 160k -shortest askfirst-demo.mp4
ffprobe -v error -show_entries format=duration,size -show_entries stream=codec_name,width,height -of default=noprint_wrappers=1 askfirst-demo.mp4
