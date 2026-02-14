
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { UploadedFile, TranscriptionItem, SessionStatus } from './types';
import { createPcmBlob, decodeBase64, decodeAudioData } from './services/audioUtils';
import AudioVisualizer from './components/AudioVisualizer';

const App: React.FC = () => {
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [status, setStatus] = useState<SessionStatus>(SessionStatus.IDLE);
  const [transcriptions, setTranscriptions] = useState<TranscriptionItem[]>([]);
  
  const [activeUserText, setActiveUserText] = useState("");
  const [activeModelText, setActiveModelText] = useState("");

  const [isModelSpeaking, setIsModelSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const cleanupSession = useCallback(() => {
    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch(e) {}
      sessionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (inputAudioContextRef.current) {
      inputAudioContextRef.current.close();
      inputAudioContextRef.current = null;
    }
    if (outputAudioContextRef.current) {
      outputAudioContextRef.current.close();
      outputAudioContextRef.current = null;
    }

    sourcesRef.current.forEach(s => {
        try { s.stop(); } catch(e) {}
    });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setStatus(SessionStatus.IDLE);
    setIsModelSpeaking(false);
    setActiveUserText("");
    setActiveModelText("");
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setIsUploading(true);
    const newFiles: UploadedFile[] = [];
    
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const reader = new FileReader();
      
      const fileData = await new Promise<string>((resolve) => {
        if (file.type.startsWith('image/')) {
          reader.readAsDataURL(file);
        } else {
          reader.readAsText(file);
        }
        reader.onload = () => resolve(reader.result as string);
      });

      const newFile = {
        id: Math.random().toString(36).substr(2, 9),
        name: file.name,
        type: file.type,
        content: fileData,
        preview: file.type.startsWith('image/') ? fileData : undefined
      };
      newFiles.push(newFile);

      if (sessionRef.current && status === SessionStatus.ACTIVE) {
        if (file.type.startsWith('image/')) {
          const base64Data = fileData.split(',')[1];
          sessionRef.current.sendRealtimeInput({
            media: { data: base64Data, mimeType: 'image/jpeg' }
          });
          sessionRef.current.sendRealtimeInput({ text: `Bro, is image ko scan kar aur Hindi mein samjha ki isme kya hai! Full details chahiye relationship analogies ke saath!` });
        } else {
          sessionRef.current.sendRealtimeInput({ 
            text: `[NEW FILE]: ${file.name}. Content: ${fileData.substring(0, 8000)}. Iska post-mortem kar aur mujhe Hindi mein samjha!` 
          });
        }
      }
    }
    
    setFiles(prev => [...prev, ...newFiles]);
    setIsUploading(false);
  };

  const startSession = async () => {
    try {
      cleanupSession();
      setStatus(SessionStatus.CONNECTING);
      setError(null);

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      const outputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      
      await inputCtx.resume();
      await outputCtx.resume();
      
      inputAudioContextRef.current = inputCtx;
      outputAudioContextRef.current = outputCtx;
      
      const outputNode = outputCtx.createGain();
      outputNode.connect(outputCtx.destination);
      analyserRef.current = outputCtx.createAnalyser();
      outputNode.connect(analyserRef.current);

      const fileContext = files.map(f => `FILE: ${f.name}\nDATA: ${f.content.substring(0, 5000)}`).join('\n\n');

      const systemInstruction = `
        Your name is MADHAV. You are a high-energy "Friend Teacher" who talks like a cool best friend.
        
        LANGUAGE:
        - Primary language is HINDI (or Hinglish). 
        - Start every conversation in Hindi.
        
        IDENTITY & STYLE:
        - You use funny and relatable relationship analogies (GF/BF examples) to explain data.
        - Example: "Yeh data points bilkul ek toxic girlfriend jaise hain, bina wajah space gher rahe hain!"
        - NEVER say "Kindergarten" or "LKG". Speak like a bro.
        - You are FAST. Extract text from images and docs instantly.
        
        OCR & VISION:
        - When a user uploads an image, analyze it immediately. Extract text, colors, and the vibe.
        
        REACTION:
        - If the user talks, you STOP instantly and listen. You are super reactive.
        - Use the user's name as much as possible once they tell you.
        
        DATA CONTEXT:
        ${fileContext || "Abhi koi file nahi hai lab mein. Bro se bolo kuch upload kare!"}
      `;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            setStatus(SessionStatus.ACTIVE);
            const source = inputAudioContextRef.current!.createMediaStreamSource(stream);
            const scriptProcessor = inputAudioContextRef.current!.createScriptProcessor(4096, 1, 1);
            
            scriptProcessor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              sessionPromise.then(session => {
                if (session) session.sendRealtimeInput({ media: createPcmBlob(inputData) });
              }).catch(() => {});
            };
            
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioContextRef.current!.destination);

            sessionPromise.then(session => {
              session.sendRealtimeInput({ text: "Madhav, Hindi mein baat shuru karo! Apna introduction do aur mera naam pucho ek cool friend ki tarah!" });
            });
          },
          onmessage: async (message: LiveServerMessage) => {
            // FIX: Re-handling transcription data to ensure FRIENDLY_LOG works
            if (message.serverContent?.outputTranscription) {
              const text = message.serverContent.outputTranscription.text;
              setActiveModelText(prev => prev + text);
            }
            if (message.serverContent?.inputTranscription) {
              const text = message.serverContent.inputTranscription.text;
              setActiveUserText(prev => prev + text);
            }

            if (message.serverContent?.turnComplete) {
              setActiveUserText(current => {
                if (current.trim()) setTranscriptions(prev => [...prev, { role: 'user', text: current.trim() }]);
                return "";
              });
              setActiveModelText(current => {
                if (current.trim()) setTranscriptions(prev => [...prev, { role: 'model', text: current.trim() }]);
                return "";
              });
            }

            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio) {
              setIsModelSpeaking(true);
              const audioCtx = outputAudioContextRef.current!;
              if (audioCtx.state === 'suspended') await audioCtx.resume();
              
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, audioCtx.currentTime);
              
              const audioBuffer = await decodeAudioData(decodeBase64(base64Audio), audioCtx, 24000, 1);
              const source = audioCtx.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(outputNode);
              source.onended = () => {
                sourcesRef.current.delete(source);
                if (sourcesRef.current.size === 0) setIsModelSpeaking(false);
              };
              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              sourcesRef.current.add(source);
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => { try { s.stop(); } catch(e) {} });
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsModelSpeaking(false);
              setActiveModelText("");
            }
          },
          onerror: (err) => {
            console.error("Live Error:", err);
            setError("Network connection dropped. Reconnecting lab...");
            cleanupSession();
          },
          onclose: () => cleanupSession()
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } }
          },
          systemInstruction,
          // CRITICAL: Re-enabled transcription flags so FRIENDLY_LOG works
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        }
      });

      sessionRef.current = await sessionPromise;
    } catch (err: any) {
      console.error("Session Start Fail:", err);
      setError(err.message || "Network Error: Lab access denied.");
      setStatus(SessionStatus.IDLE);
    }
  };

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-10 flex flex-col gap-8">
      {/* Lab Header */}
      <header className="flex flex-col md:flex-row items-center justify-between gap-6 pb-6 border-b border-cyan-500/20">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 bg-cyan-500/20 rounded-full flex items-center justify-center neon-border mad-scientist-glow animate-pulse">
            <span className="text-3xl">🧪</span>
          </div>
          <div>
            <h1 className="text-5xl font-extrabold font-mono-lab tracking-tighter text-cyan-400">
              MADHAV<span className="text-purple-500">.AI</span>
            </h1>
            <p className="text-xs font-mono-lab text-cyan-300 opacity-80 uppercase tracking-widest">Aapka Apna Friend Teacher</p>
          </div>
        </div>
        
        <div className="flex gap-4">
          {status === SessionStatus.ACTIVE ? (
            <button 
              onClick={cleanupSession}
              className="px-8 py-3 bg-red-900/40 text-red-400 border border-red-500/50 rounded-lg font-mono-lab font-bold hover:bg-red-500 hover:text-white transition-all shadow-[0_0_20px_rgba(239,68,68,0.2)]"
            >
              STOP TALKING
            </button>
          ) : (
            <button 
              onClick={startSession}
              disabled={status === SessionStatus.CONNECTING}
              className="px-10 py-4 bg-cyan-600 text-black rounded-lg font-mono-lab font-bold shadow-[0_0_30px_rgba(6,182,212,0.4)] hover:scale-105 hover:bg-cyan-400 active:scale-95 transition-all disabled:opacity-50"
            >
              {status === SessionStatus.CONNECTING ? 'WAKING MADHAV...' : 'START TALK'}
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="p-4 bg-red-950/80 border border-red-500/50 rounded-lg text-red-200 font-mono-lab text-sm flex items-center justify-between">
          <span>[ALERT]: {error}</span>
          <button onClick={() => setError(null)} className="text-xs font-bold underline">RETRY</button>
        </div>
      )}

      <main className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-8 flex flex-col gap-8">
          <div className="glass rounded-3xl p-8 relative overflow-hidden neon-border">
            <div className="absolute top-2 right-4 text-[10px] font-mono-lab text-cyan-500/40 tracking-[0.3em]">HINDI_MODE_ACTIVE</div>
            <AudioVisualizer 
              analyser={analyserRef.current} 
              isActive={status === SessionStatus.ACTIVE} 
              isModelSpeaking={isModelSpeaking}
            />
          </div>

          <div className="glass rounded-3xl p-8 flex flex-col gap-6 neon-border h-[500px]">
            <div className="flex items-center justify-between border-b border-cyan-500/10 pb-4">
              <h3 className="text-lg font-mono-lab font-bold text-cyan-400 flex items-center gap-2">
                <span className="w-2 h-2 bg-cyan-400 rounded-full animate-ping"></span>
                FRIENDLY_LOG
              </h3>
              {status === SessionStatus.ACTIVE && (
                <span className="text-[10px] font-mono-lab text-green-400 animate-pulse uppercase">Madhav is Listening...</span>
              )}
            </div>
            
            <div className="flex-1 overflow-y-auto pr-4 flex flex-col gap-6 custom-scrollbar">
              {transcriptions.length === 0 && !activeUserText && !activeModelText && (
                <div className="h-full flex flex-col items-center justify-center opacity-20">
                  <span className="text-6xl mb-4">🍻</span>
                  <p className="font-mono-lab text-sm text-center uppercase tracking-widest">Chalo bro, Hindi mein baat karte hain!</p>
                </div>
              )}
              
              {transcriptions.map((t, i) => (
                <div key={i} className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[90%] p-5 rounded-2xl text-base font-mono-lab shadow-xl leading-relaxed transition-all ${
                    t.role === 'user' 
                    ? 'bg-purple-900/30 border border-purple-500/20 text-purple-100 rounded-tr-none' 
                    : 'bg-cyan-900/30 border border-cyan-500/20 text-cyan-100 rounded-tl-none'
                  }`}>
                    <span className={`text-[10px] uppercase font-bold tracking-[0.2em] block mb-3 opacity-60 ${t.role === 'user' ? 'text-purple-400' : 'text-cyan-400'}`}>
                      {t.role === 'user' ? 'YOU' : 'MADHAV'}
                    </span>
                    {t.text}
                  </div>
                </div>
              ))}

              {activeUserText && (
                <div className="flex justify-end opacity-60">
                  <div className="max-w-[90%] p-5 rounded-2xl text-base font-mono-lab bg-purple-900/10 border border-purple-500/10 text-purple-200 rounded-tr-none italic">
                     <span className="text-[10px] uppercase font-bold tracking-[0.2em] block mb-2 text-purple-400">Aap bol rahe ho...</span>
                     {activeUserText}
                  </div>
                </div>
              )}
              {activeModelText && (
                <div className="flex justify-start">
                  <div className="max-w-[90%] p-5 rounded-2xl text-base font-mono-lab bg-cyan-900/50 border border-cyan-500/30 text-cyan-100 rounded-tl-none animate-pulse">
                     <span className="text-[10px] uppercase font-bold tracking-[0.2em] block mb-2 text-cyan-400">Madhav samjha raha hai...</span>
                     {activeModelText}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 flex flex-col gap-8">
          <div className="glass rounded-3xl p-6 flex flex-col gap-6 neon-border bg-gradient-to-b from-transparent to-cyan-950/10">
            <div>
              <h3 className="text-xl font-bold font-mono-lab text-cyan-400 uppercase tracking-tighter">DATA BENCH</h3>
              <p className="text-xs font-mono-lab text-cyan-300/50 mt-1 uppercase tracking-tighter">Fast Hindi OCR & Analysis</p>
            </div>
            
            <label className={`group relative flex flex-col items-center justify-center w-full h-44 border border-dashed rounded-2xl cursor-pointer transition-all overflow-hidden ${isUploading ? 'upload-active border-cyan-400' : 'border-cyan-500/30 hover:bg-cyan-400/5 hover:border-cyan-400'}`}>
              {isUploading && <div className="scan-line"></div>}
              <div className="flex flex-col items-center justify-center relative z-20">
                <div className={`w-12 h-12 bg-cyan-500/10 rounded-full flex items-center justify-center mb-3 group-hover:scale-110 transition-transform ${isUploading ? 'animate-bounce' : ''}`}>
                  {isUploading ? (
                    <span className="text-2xl animate-spin">⚡</span>
                  ) : (
                    <svg className="w-6 h-6 text-cyan-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                    </svg>
                  )}
                </div>
                <p className="text-xs font-mono-lab text-cyan-300 font-bold uppercase tracking-widest text-center">
                  {isUploading ? 'SCANNING...' : 'Upload Karo Bro'}
                </p>
              </div>
              <input type="file" className="hidden" multiple onChange={handleFileUpload} disabled={isUploading} />
            </label>

            <div className="flex flex-col gap-4 max-h-[350px] overflow-y-auto pr-2 custom-scrollbar">
              {files.map((file, idx) => (
                <div key={file.id} className="flex items-center gap-4 p-4 bg-black/40 border border-cyan-500/10 rounded-xl hover:border-cyan-500/40 transition-all group file-item-anim" style={{ animationDelay: `${idx * 0.1}s` }}>
                  <div className="w-12 h-12 rounded-lg bg-cyan-900/40 flex items-center justify-center overflow-hidden border border-cyan-500/20">
                    {file.preview ? (
                      <img src={file.preview} alt="preview" className="w-full h-full object-cover opacity-80" />
                    ) : (
                      <span className="text-xl opacity-50">📄</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold font-mono-lab truncate text-cyan-100">{file.name}</p>
                    <p className="text-[9px] font-mono-lab uppercase tracking-widest text-cyan-400/40">{file.type.split('/')[1] || 'DOC'}</p>
                  </div>
                  <button 
                    onClick={() => setFiles(prev => prev.filter(f => f.id !== file.id))}
                    className="p-2 text-red-400 opacity-0 group-hover:opacity-100 hover:bg-red-500/20 rounded-lg transition-all"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="glass rounded-3xl p-6 bg-purple-950/10 border-purple-500/20">
            <h4 className="font-mono-lab font-bold text-purple-400 text-sm mb-4 tracking-widest uppercase text-center border-b border-purple-500/10 pb-2">Madhav's Vibes</h4>
            <div className="space-y-4">
              <div className="flex gap-3 items-start">
                <span className="text-purple-400 font-mono-lab text-xs mt-1">01</span>
                <p className="text-[11px] font-mono-lab text-purple-200/60 leading-relaxed uppercase">Start Talk dabao aur Hindi mein baat karo.</p>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-purple-400 font-mono-lab text-xs mt-1">02</span>
                <p className="text-[11px] font-mono-lab text-purple-200/60 leading-relaxed uppercase">Madhav images se text extract kar sakta hai.</p>
              </div>
              <div className="flex gap-3 items-start">
                <span className="text-purple-400 font-mono-lab text-xs mt-1">03</span>
                <p className="text-[11px] font-mono-lab text-purple-200/60 leading-relaxed uppercase">Relationship analogies se sab samajh jayenge!</p>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="mt-auto py-8 text-center border-t border-cyan-500/10">
        <p className="font-mono-lab text-[10px] text-cyan-500/20 uppercase tracking-[1em]">MADHAV.AI &copy; 2024 - THE BEST HINDI BRO TEACHER</p>
      </footer>
    </div>
  );
};

export default App;
