// Web Audio API ambient noise synthesizer and chime player

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseNode: AudioNode | null = null;
  private gainNode: GainNode | null = null;
  private currentType: 'rain' | 'forest' | 'waves' | 'whitenoise' | 'off' = 'off';

  private initCtx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  public playChime() {
    try {
      this.initCtx();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;

      // Dual-sine chime (warm bell harmonics)
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'sine';

      // C6 note (1046.5Hz) & G6 note (1567.98Hz)
      osc1.frequency.setValueAtTime(1046.5, now);
      osc2.frequency.setValueAtTime(1567.98, now);

      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.3, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.ctx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 2.5);
      osc2.stop(now + 2.5);
    } catch (e) {
      console.warn('Audio chime playback failed', e);
    }
  }

  public playGiveUpSound() {
    try {
      this.initCtx();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(120, now + 0.6);

      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.6);
    } catch (e) {
      console.warn('Give up sound failed', e);
    }
  }

  public setAmbience(type: 'rain' | 'forest' | 'waves' | 'whitenoise' | 'off') {
    this.stopAmbience();
    if (type === 'off') return;

    try {
      this.initCtx();
      if (!this.ctx) return;

      this.currentType = type;
      const bufferSize = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = buffer.getChannelData(0);

      // Generate brownian/pink noise for ambient atmosphere
      let lastOut = 0.0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 3.5; // boost
      }

      const whiteNoiseSource = this.ctx.createBufferSource();
      whiteNoiseSource.buffer = buffer;
      whiteNoiseSource.loop = true;

      // Filter settings based on ambience mode
      const filter = this.ctx.createBiquadFilter();
      if (type === 'rain') {
        filter.type = 'lowpass';
        filter.frequency.value = 1000;
      } else if (type === 'forest') {
        filter.type = 'bandpass';
        filter.frequency.value = 1800;
        filter.Q.value = 3;
      } else if (type === 'waves') {
        filter.type = 'lowpass';
        filter.frequency.value = 400;
      } else {
        filter.type = 'lowpass';
        filter.frequency.value = 3000;
      }

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.setValueAtTime(0.08, this.ctx.currentTime);

      whiteNoiseSource.connect(filter);
      filter.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);

      whiteNoiseSource.start();
      this.noiseNode = whiteNoiseSource;
    } catch (e) {
      console.warn('Failed to start ambient sound', e);
    }
  }

  public stopAmbience() {
    if (this.noiseNode) {
      try {
        (this.noiseNode as any).stop();
      } catch (e) {
        // ignore
      }
      this.noiseNode = null;
    }
    this.currentType = 'off';
  }

  public getActiveAmbience() {
    return this.currentType;
  }
}

export const soundEngine = new SoundEngine();
