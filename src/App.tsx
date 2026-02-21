import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Trophy, Play, RotateCcw, Crosshair, Zap, Shield, Skull, Terminal } from 'lucide-react';

// --- Constants & Types ---
const WORLD_SIZE = 3000;
const FOOD_COUNT = 150;
const RECORD_DIST = 4; // Distance between recorded history points
const SEGMENT_SPACING_IDX = 6; // How many history points apart segments are
const FOOD_COLORS = ['#facc15', '#06b6d4', '#f43f5e', '#3b82f6', '#a855f7', '#4ade80'];
const BOT_COUNT = 5;
const BOT_RESPAWN_DELAY = 5000;

type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';

interface GameConfig {
  baseSpeed: number;
  turnSpeed: number;
  speedInc: number;
}

const DIFFICULTY_CONFIG: Record<Difficulty, GameConfig> = {
  EASY: { baseSpeed: 150, turnSpeed: 3.5, speedInc: 0.2 },
  MEDIUM: { baseSpeed: 220, turnSpeed: 4.5, speedInc: 0.5 },
  HARD: { baseSpeed: 320, turnSpeed: 5.5, speedInc: 1.2 },
};

interface Point {
  x: number;
  y: number;
}

interface Food extends Point {
  color: string;
  size: number;
  value: number;
  isSuper?: boolean;
}

interface Particle extends Point {
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface SnakeEntity {
  head: Point;
  angle: number;
  targetAngle: number;
  history: Point[];
  length: number;
  speed: number;
  dead: boolean;
  respawnTime: number;
  color: string;
  isBot: boolean;
  decisionTimer?: number;
  isBoosting?: boolean;
}

interface KillFeedItem {
  id: number;
  text: string;
  time: number;
}

// --- Main Component ---
export default function App() {
  // React State for UI
  const [gameState, setGameState] = useState<'MENU' | 'PLAYING' | 'GAME_OVER'>('MENU');
  const [difficulty, setDifficulty] = useState<Difficulty>('MEDIUM');
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => {
    const saved = localStorage.getItem('cyberpunk-snake-io-highscore');
    return saved ? parseInt(saved, 10) : 0;
  });
  const [killFeed, setKillFeed] = useState<KillFeedItem[]>([]);

  // Refs for Game Engine
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(null);
  
  const game = useRef({
    player: {
      head: { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 },
      angle: 0,
      targetAngle: 0,
      history: [] as Point[],
      length: 10,
      speed: 200,
      dead: false,
      respawnTime: 0,
      color: '#4ade80',
      isBot: false,
      isBoosting: false
    } as SnakeEntity,
    bots: [] as SnakeEntity[],
    foods: [] as Food[],
    particles: [] as Particle[],
    lastTime: 0,
    config: DIFFICULTY_CONFIG['MEDIUM']
  });

  const addKillFeed = useCallback((text: string) => {
    setKillFeed(prev => [...prev, { id: Date.now(), text, time: Date.now() }].slice(-5));
  }, []);

  // --- Game Engine Functions ---
  const spawnFood = useCallback((count: number = 1, x?: number, y?: number, isSuper: boolean = false) => {
    const newFoods: Food[] = [];
    for (let i = 0; i < count; i++) {
      newFoods.push({
        x: x ?? Math.random() * (WORLD_SIZE - 100) + 50,
        y: y ?? Math.random() * (WORLD_SIZE - 100) + 50,
        color: isSuper ? '#facc15' : FOOD_COLORS[Math.floor(Math.random() * FOOD_COLORS.length)],
        size: isSuper ? 12 : Math.random() * 4 + 4,
        value: isSuper ? 30 : 10,
        isSuper
      });
    }
    game.current.foods.push(...newFoods);
  }, []);

  const createParticles = (x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 150 + 50;
      game.current.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 2,
        maxLife: 2,
        color,
        size: Math.random() * 3 + 2
      });
    }
  };

  const createSnake = (x: number, y: number, isBot: boolean, config: GameConfig): SnakeEntity => {
    const initialHistory: Point[] = [];
    for (let i = 0; i < 200; i++) {
      initialHistory.push({ x: x - i * RECORD_DIST, y: y });
    }
    return {
      head: { x, y },
      angle: 0,
      targetAngle: 0,
      history: initialHistory,
      length: 10,
      speed: config.baseSpeed,
      dead: false,
      respawnTime: 0,
      color: isBot ? '#3b82f6' : '#4ade80',
      isBot,
      decisionTimer: 0,
      isBoosting: false
    };
  };

  const initGame = useCallback(() => {
    const config = DIFFICULTY_CONFIG[difficulty];
    const startX = WORLD_SIZE / 2;
    const startY = WORLD_SIZE / 2;
    
    const player = createSnake(startX, startY, false, config);
    
    const bots: SnakeEntity[] = [];
    for (let i = 0; i < BOT_COUNT; i++) {
      const bx = Math.random() > 0.5 ? 100 : WORLD_SIZE - 100;
      const by = Math.random() > 0.5 ? 100 : WORLD_SIZE - 100;
      bots.push(createSnake(bx, by, true, config));
    }

    game.current = {
      player,
      bots,
      foods: [],
      particles: [],
      lastTime: performance.now(),
      config
    };

    spawnFood(FOOD_COUNT);
    setScore(0);
    setKillFeed([]);
    setGameState('PLAYING');
  }, [difficulty, spawnFood]);

  const gameOver = useCallback(() => {
    setGameState('GAME_OVER');
    setScore((currentScore) => {
      if (currentScore > highScore) {
        setHighScore(currentScore);
        localStorage.setItem('cyberpunk-snake-io-highscore', currentScore.toString());
      }
      return currentScore;
    });
  }, [highScore]);

  const handleSnakeDeath = useCallback((snake: SnakeEntity, reason: string) => {
    snake.dead = true;
    
    // Shatter Effect
    const particleCount = snake.length * 5;
    createParticles(snake.head.x, snake.head.y, snake.color, particleCount);
    
    // Drop Super Food
    for (let i = 0; i < particleCount; i++) {
      if (i % 10 === 0) {
        // Drop super food near death location with some scatter
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.random() * 50;
        spawnFood(1, snake.head.x + Math.cos(angle) * dist, snake.head.y + Math.sin(angle) * dist, true);
      }
    }

    if (snake.isBot) {
      snake.respawnTime = performance.now() + BOT_RESPAWN_DELAY;
      addKillFeed(`Enemy player terminated by ${reason}`);
    } else {
      addKillFeed(`Player terminated by ${reason}`);
      gameOver();
    }
  }, [spawnFood, addKillFeed, gameOver]);

  // --- Game Loop ---
  const updateAndDraw = useCallback((time: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const g = game.current;
    const dt = Math.min((time - g.lastTime) / 1000, 0.1);
    g.lastTime = time;

    // Remove old kill feed items
    setKillFeed(prev => prev.filter(item => Date.now() - item.time < 3000));

    if (gameState === 'PLAYING') {
      const snakes = [g.player, ...g.bots];

      snakes.forEach(snake => {
        if (snake.dead) {
          if (snake.isBot && time > snake.respawnTime) {
            const bx = Math.random() * (WORLD_SIZE - 200) + 100;
            const by = Math.random() * (WORLD_SIZE - 200) + 100;
            const newBot = createSnake(bx, by, true, g.config);
            Object.assign(snake, newBot);
            addKillFeed('New player respawned');
          }
          return;
        }

        // Speed Boost Logic
        const currentSpeed = snake.isBoosting ? snake.speed * 2 : snake.speed;

        // AI Logic
        if (snake.isBot) {
          snake.decisionTimer = (snake.decisionTimer || 0) - dt;
          if (snake.decisionTimer <= 0) {
            snake.decisionTimer = Math.random() * 0.5 + 0.2;
            
            if (Math.random() < 0.7 && g.foods.length > 0) {
              let nearest = g.foods[0];
              let minDst = Infinity;
              for (const f of g.foods) {
                const dst = Math.hypot(snake.head.x - f.x, snake.head.y - f.y);
                if (dst < minDst) {
                  minDst = dst;
                  nearest = f;
                }
              }
              snake.targetAngle = Math.atan2(nearest.y - snake.head.y, nearest.x - snake.head.x);
            } else {
              snake.targetAngle = Math.random() * Math.PI * 2;
            }
          }
        }

        // Movement
        let diff = snake.targetAngle - snake.angle;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        snake.angle += diff * g.config.turnSpeed * dt;

        snake.head.x += Math.cos(snake.angle) * currentSpeed * dt;
        snake.head.y += Math.sin(snake.angle) * currentSpeed * dt;

        // World Bounds Check
        if (snake.head.x < 0 || snake.head.x > WORLD_SIZE || snake.head.y < 0 || snake.head.y > WORLD_SIZE) {
          handleSnakeDeath(snake, 'World Border');
        }

        // History
        const lastRecord = snake.history[0];
        const distSinceLast = Math.hypot(snake.head.x - lastRecord.x, snake.head.y - lastRecord.y);
        if (distSinceLast >= RECORD_DIST) {
          snake.history.unshift({ x: snake.head.x, y: snake.head.y });
          const maxHistory = snake.length * SEGMENT_SPACING_IDX + 20;
          if (snake.history.length > maxHistory) {
            snake.history.length = maxHistory;
          }
        }

        // Food Collision
        let scoreGained = 0;
        for (let i = g.foods.length - 1; i >= 0; i--) {
          const f = g.foods[i];
          if (Math.hypot(snake.head.x - f.x, snake.head.y - f.y) < 20 + f.size) {
            g.foods.splice(i, 1);
            scoreGained += f.value;
            snake.length += 1;
            snake.speed += g.config.speedInc;
            spawnFood(1);
          }
        }
        if (!snake.isBot && scoreGained > 0) {
          setScore(s => s + scoreGained);
        }

        // Snake Collision
        snakes.forEach(otherSnake => {
          if (otherSnake.dead || snake === otherSnake) return;

          for (let i = 0; i < otherSnake.length; i++) {
            const idx = i * SEGMENT_SPACING_IDX;
            if (idx < otherSnake.history.length) {
              const seg = otherSnake.history[idx];
              if (Math.hypot(snake.head.x - seg.x, snake.head.y - seg.y) < 18) {
                handleSnakeDeath(snake, otherSnake.isBot ? 'Enemy Bot' : 'Player');
                break; 
              }
            }
          }
        });
      });

      // Update Particles
      for (let i = g.particles.length - 1; i >= 0; i--) {
        const p = g.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) {
          g.particles.splice(i, 1);
        }
      }
    }

    // --- Rendering ---
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    
    ctx.translate(cx - g.player.head.x, cy - g.player.head.y);

    // Grid
    ctx.strokeStyle = '#112233';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const gridSpacing = 100;
    const startX = Math.floor((g.player.head.x - cx) / gridSpacing) * gridSpacing;
    const startY = Math.floor((g.player.head.y - cy) / gridSpacing) * gridSpacing;
    const endX = startX + canvas.width + gridSpacing * 2;
    const endY = startY + canvas.height + gridSpacing * 2;

    for (let x = Math.max(0, startX); x <= Math.min(WORLD_SIZE, endX); x += gridSpacing) {
      ctx.moveTo(x, Math.max(0, startY));
      ctx.lineTo(x, Math.min(WORLD_SIZE, endY));
    }
    for (let y = Math.max(0, startY); y <= Math.min(WORLD_SIZE, endY); y += gridSpacing) {
      ctx.moveTo(Math.max(0, startX), y);
      ctx.lineTo(Math.min(WORLD_SIZE, endX), y);
    }
    ctx.stroke();

    // Borders
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 10;
    ctx.strokeRect(0, 0, WORLD_SIZE, WORLD_SIZE);
    ctx.strokeStyle = '#ef444440';
    ctx.lineWidth = 30;
    ctx.strokeRect(0, 0, WORLD_SIZE, WORLD_SIZE);

    // Foods
    g.foods.forEach(f => {
      ctx.fillStyle = f.color;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = f.color + '40';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.size * 2.5, 0, Math.PI * 2);
      ctx.fill();
    });

    // Particles
    g.particles.forEach(p => {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.life / p.maxLife;
      ctx.beginPath();
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      ctx.fill();
      ctx.globalAlpha = 1;
    });

    // Snakes
    const allSnakes = [...g.bots, g.player];
    allSnakes.forEach(snake => {
      if (snake.dead) return;

      const bodyColor = snake.isBot ? '#3b82f6' : '#a855f7';
      const headColor = snake.isBot ? '#60a5fa' : '#4ade80';
      const glowColor = snake.isBot ? '#3b82f640' : '#a855f730';

      // Boost Trail
      if (snake.isBoosting) {
        ctx.save();
        ctx.globalAlpha = 0.3;
        for (let i = 1; i < 5; i++) {
          const idx = i * 4;
          if (idx < snake.history.length) {
            const pos = snake.history[idx];
            ctx.fillStyle = headColor;
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, 14, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // Body
      for (let i = snake.length - 1; i >= 1; i--) {
        const idx = i * SEGMENT_SPACING_IDX;
        if (idx < snake.history.length) {
          const pos = snake.history[idx];
          const isNearTail = i > snake.length - 3;
          const size = isNearTail ? 10 : 14;
          
          ctx.fillStyle = bodyColor;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, size, 0, Math.PI * 2);
          ctx.fill();
          
          ctx.fillStyle = glowColor;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, size * 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Head
      ctx.fillStyle = headColor;
      ctx.beginPath();
      ctx.arc(snake.head.x, snake.head.y, 16, 0, Math.PI * 2);
      ctx.fill();
      
      ctx.fillStyle = headColor + '40';
      ctx.beginPath();
      ctx.arc(snake.head.x, snake.head.y, 28, 0, Math.PI * 2);
      ctx.fill();

      // Eyes
      ctx.fillStyle = '#ffffff';
      const eyeOffset = 7;
      const eyeAngle = Math.PI / 3.5;
      const ex1 = snake.head.x + Math.cos(snake.angle - eyeAngle) * eyeOffset;
      const ey1 = snake.head.y + Math.sin(snake.angle - eyeAngle) * eyeOffset;
      const ex2 = snake.head.x + Math.cos(snake.angle + eyeAngle) * eyeOffset;
      const ey2 = snake.head.y + Math.sin(snake.angle + eyeAngle) * eyeOffset;
      
      ctx.beginPath(); ctx.arc(ex1, ey1, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(ex2, ey2, 3.5, 0, Math.PI * 2); ctx.fill();

      // Pupils
      ctx.fillStyle = '#000000';
      const px1 = ex1 + Math.cos(snake.angle) * 1.5;
      const py1 = ey1 + Math.sin(snake.angle) * 1.5;
      const px2 = ex2 + Math.cos(snake.angle) * 1.5;
      const py2 = ey2 + Math.sin(snake.angle) * 1.5;
      ctx.beginPath(); ctx.arc(px1, py1, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px2, py2, 1.5, 0, Math.PI * 2); ctx.fill();
    });

    ctx.restore();

    requestRef.current = requestAnimationFrame(updateAndDraw);
  }, [gameState, gameOver, handleSnakeDeath]);

  // --- Event Listeners ---
  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    requestRef.current = requestAnimationFrame(updateAndDraw);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [updateAndDraw]);

  useEffect(() => {
    const handlePointerMove = (e: MouseEvent | TouchEvent) => {
      if (gameState !== 'PLAYING') return;
      
      let clientX, clientY;
      if ('touches' in e) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      } else {
        clientX = e.clientX;
        clientY = e.clientY;
      }

      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      
      game.current.player.targetAngle = Math.atan2(clientY - cy, clientX - cx);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        game.current.player.isBoosting = true;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        game.current.player.isBoosting = false;
      }
    };

    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('touchmove', handlePointerMove, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    
    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('touchmove', handlePointerMove);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [gameState]);

  // Prevent scrolling on touch
  useEffect(() => {
    const preventDefault = (e: TouchEvent) => {
      if (gameState === 'PLAYING') e.preventDefault();
    };
    document.addEventListener('touchmove', preventDefault, { passive: false });
    return () => document.removeEventListener('touchmove', preventDefault);
  }, [gameState]);

  // --- UI Components ---
  return (
    <div className="relative w-full h-screen bg-black overflow-hidden font-mono text-cyan-50 select-none">
      <canvas ref={canvasRef} className="absolute inset-0 block" />

      {/* In-Game HUD */}
      {gameState === 'PLAYING' && (
        <>
          <div className="absolute top-0 left-0 w-full p-6 flex justify-between items-start pointer-events-none">
            <div>
              <h1 className="text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-green-400 to-cyan-500 drop-shadow-[0_0_8px_rgba(74,222,128,0.5)]">
                NEON.IO
              </h1>
              <div className="text-sm text-cyan-400/80 mt-1 flex items-center gap-2">
                <Crosshair size={14} /> {difficulty}
              </div>
            </div>
            
            <div className="flex gap-6 text-right">
              <div className="flex flex-col items-end">
                <span className="text-xs text-cyan-500/70 uppercase tracking-widest">Score</span>
                <span className="text-2xl font-bold text-green-400 drop-shadow-[0_0_8px_rgba(74,222,128,0.5)]">{score}</span>
              </div>
              <div className="flex flex-col items-end">
                <span className="text-xs text-purple-400/70 uppercase tracking-widest flex items-center gap-1">
                  <Trophy className="w-3 h-3" /> Best
                </span>
                <span className="text-2xl font-bold text-purple-400 drop-shadow-[0_0_8px_rgba(168,85,247,0.5)]">{highScore}</span>
              </div>
            </div>
          </div>

          {/* Kill Feed */}
          <div className="absolute top-24 right-6 w-64 flex flex-col items-end gap-2 pointer-events-none">
            {killFeed.map(item => (
              <div key={item.id} className="bg-black/60 border border-cyan-500/30 px-3 py-1 rounded text-xs text-cyan-400 flex items-center gap-2 animate-in slide-in-from-right fade-in duration-300">
                <Terminal size={12} />
                {item.text}
              </div>
            ))}
          </div>

          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-cyan-500/50 text-sm pointer-events-none">
            Hold <span className="text-cyan-400 font-bold">SPACE</span> for Speed Boost
          </div>
        </>
      )}

      {/* Main Menu Overlay */}
      {gameState === 'MENU' && (
        <div className="absolute inset-0 bg-gray-950/80 backdrop-blur-md flex flex-col items-center justify-center z-20">
          <div className="max-w-md w-full p-8 bg-gray-900/50 border border-cyan-500/30 rounded-2xl shadow-[0_0_40px_rgba(6,182,212,0.15)] text-center">
            <h1 className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-br from-green-400 via-cyan-400 to-purple-500 mb-2 drop-shadow-[0_0_15px_rgba(6,182,212,0.5)] tracking-tighter">
              NEON.IO
            </h1>
            <p className="text-cyan-400/70 mb-8 text-sm uppercase tracking-widest">Cyberpunk Survival</p>

            <div className="mb-8">
              <h3 className="text-sm text-cyan-500/70 uppercase tracking-widest mb-4">Select Difficulty</h3>
              <div className="grid grid-cols-3 gap-3">
                {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((level) => (
                  <button
                    key={level}
                    onClick={() => setDifficulty(level)}
                    className={`py-3 px-2 rounded-xl border flex flex-col items-center gap-2 transition-all ${
                      difficulty === level
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.4)]'
                        : 'bg-gray-950/50 border-gray-800 text-gray-500 hover:border-cyan-500/50 hover:text-cyan-500'
                    }`}
                  >
                    {level === 'EASY' && <Shield size={20} />}
                    {level === 'MEDIUM' && <Zap size={20} />}
                    {level === 'HARD' && <Skull size={20} />}
                    <span className="text-xs font-bold tracking-wider">{level}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs text-gray-400 mb-8 space-y-2 bg-black/30 p-4 rounded-lg border border-white/5">
              <p>Desktop: Move mouse to steer. Space to Boost.</p>
              <p>Mobile: Drag finger to steer.</p>
              <p className="text-purple-400">Eat data-bits to grow. Avoid your tail and the red borders.</p>
            </div>

            <button 
              onClick={initGame}
              className="w-full py-4 bg-green-500/20 border border-green-400 text-green-400 rounded-xl hover:bg-green-500/40 hover:text-green-300 transition-all flex items-center justify-center gap-3 uppercase tracking-widest font-bold shadow-[0_0_20px_rgba(74,222,128,0.3)] cursor-pointer group"
            >
              <Play className="w-6 h-6 group-hover:scale-110 transition-transform" /> Initialize Link
            </button>
          </div>
        </div>
      )}

      {/* Game Over Overlay */}
      {gameState === 'GAME_OVER' && (
        <div className="absolute inset-0 bg-red-950/90 backdrop-blur-md flex flex-col items-center justify-center z-20">
          <div className="text-6xl font-black text-red-500 mb-4 drop-shadow-[0_0_25px_rgba(239,68,68,0.8)] tracking-widest uppercase text-center animate-glitch">
            System<br/>Failure
          </div>
          
          <div className="bg-black/40 border border-red-500/30 p-6 rounded-2xl mb-8 text-center min-w-[250px]">
            <div className="text-red-400/70 text-sm uppercase tracking-widest mb-1">Final Score</div>
            <div className="text-5xl font-bold text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.5)] mb-4">{score}</div>
            
            {score >= highScore && score > 0 && (
              <div className="text-yellow-400 text-sm font-bold tracking-widest uppercase animate-pulse flex items-center justify-center gap-2">
                <Trophy size={16} /> New High Score!
              </div>
            )}
          </div>

          <button 
            onClick={() => setGameState('MENU')}
            className="px-8 py-4 bg-red-500/20 border border-red-400 text-red-300 rounded-xl hover:bg-red-500/40 hover:text-white transition-all flex items-center gap-3 uppercase tracking-widest font-bold shadow-[0_0_20px_rgba(239,68,68,0.4)] cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" /> Reboot System
          </button>
        </div>
      )}
    </div>
  );
}
