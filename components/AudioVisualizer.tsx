
import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  analyser: AnalyserNode | null;
  isActive: boolean;
  isModelSpeaking: boolean;
}

const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ analyser, isActive, isModelSpeaking }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationId: number;
    const dataArray = new Uint8Array(analyser ? analyser.frequencyBinCount : 0);

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      let volume = 0;
      if (analyser && isActive) {
        analyser.getByteFrequencyData(dataArray);
        const sum = dataArray.reduce((acc, val) => acc + val, 0);
        volume = sum / dataArray.length;
      }

      const baseRadius = 70;
      const pulseRadius = baseRadius + (volume * 1.2);
      const centerX = width / 2;
      const centerY = height / 2;

      // Outer glow
      const gradient = ctx.createRadialGradient(centerX, centerY, baseRadius, centerX, centerY, pulseRadius * 2.5);
      gradient.addColorStop(0, isModelSpeaking ? 'rgba(0, 255, 204, 0.4)' : 'rgba(153, 0, 255, 0.2)');
      gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
      
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(centerX, centerY, pulseRadius * 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Main Orb (The Brain of MADHAV)
      ctx.beginPath();
      ctx.arc(centerX, centerY, pulseRadius, 0, Math.PI * 2);
      ctx.fillStyle = isModelSpeaking ? '#00ffcc' : '#9900ff';
      ctx.shadowBlur = 40;
      ctx.shadowColor = isModelSpeaking ? '#00ffcc' : '#9900ff';
      ctx.fill();

      // Digital Pulse Rings
      if (isActive) {
        for(let i=1; i<=3; i++) {
          ctx.strokeStyle = `rgba(${isModelSpeaking ? '0, 255, 204' : '153, 0, 255'}, ${0.2 / i})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(centerX, centerY, pulseRadius * (1 + i * 0.4), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Core "Intelligence" Spark
      ctx.beginPath();
      ctx.arc(centerX - pulseRadius * 0.3, centerY - pulseRadius * 0.3, pulseRadius * 0.15, 0, Math.PI * 2);
      ctx.fillStyle = 'white';
      ctx.fill();

      animationId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animationId);
  }, [analyser, isActive, isModelSpeaking]);

  return (
    <div className="relative flex items-center justify-center w-full h-80">
      <canvas ref={canvasRef} width={500} height={500} className="max-w-full h-auto" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none text-center">
        {!isActive && <p className="text-cyan-400 font-mono-lab text-xs tracking-widest animate-pulse">INITIATING LAB...</p>}
        {isActive && !isModelSpeaking && <p className="text-purple-400 font-mono-lab text-xs tracking-widest opacity-70">MADHAV SCANNING...</p>}
        {isActive && isModelSpeaking && <p className="text-cyan-200 font-mono-lab text-sm font-bold animate-bounce uppercase tracking-tighter">Science In Progress!</p>}
      </div>
    </div>
  );
};

export default AudioVisualizer;
