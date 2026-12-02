'use strict';
/**
 * V2 audio install (owner B8). Called once from main.js after the world is built:
 *   sim.services.music = installAudioV2(sim, engine)
 * Attaches to the existing AudioEngine (sim.services.audio): world audio (weather layers, birds, footsteps)
 * driven by engine.addUpdate, `audio.birds` (sing / species / register), the ZEHN Calm music service,
 * and the Options → Audio tab (order 30). Every piece is optional and guarded.
 */
const B = require('./birds.js');
const N = require('./nature.js');
const { Music } = require('./music.js');

function installAudioV2(sim, engine) {
  const audio = sim.services.audio;
  let world = null;
  if (audio) {
    try { world = new N.WorldAudio(sim, audio, engine || null); } catch (e) { console.warn('[ZEHN] world audio unavailable:', e); world = null; }
    audio.world = world;
    audio.birds = {
      species: () => Object.keys(B.SPECIES),
      info: (id) => B.SPECIES[id] || null,
      /** Fauna (M7): sing at a position; returns {phrase, dur, t0} for beak/throat sync. Also emits 'bird:call'. */
      sing: (species, pos, opts) => (world ? world.sing(species, pos, opts) : null),
      register: (id, recipe) => B.registerSpecies(id, recipe),
    };
    audio.sfx = { list: () => Object.keys(N.SFX), add: N.addSfx, play: (id) => (world ? world.test(id) : null) };
  }
  const music = new Music(sim, audio || null, world);
  const opt = sim.services.options;
  if (opt && opt.addTab) opt.addTab('audio', '🔊 Audio', (c, s) => require('./audiotab.js').renderAudioTab(c, s), 30);
  return music;
}

module.exports = { installAudioV2 };
