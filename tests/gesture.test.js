import test from 'node:test';
import assert from 'node:assert/strict';
import { recognizeGesture } from '../src/gesture.js';
const samples={
Fireball:Array.from({length:64},(_,i)=>{const a=2*Math.PI*i/63;return{x:180+Math.cos(a)*90,y:120+Math.sin(a)*90};}),
Thunderbolt:[{x:10,y:0},{x:65,y:38},{x:40,y:48},{x:100,y:90},{x:72,y:108},{x:120,y:170}],
Frost:[{x:0,y:0},{x:100,y:175},{x:-100,y:175},{x:0,y:0}],
Gravity:Array.from({length:60},(_,i)=>{const t=i/59,a=t*Math.PI*4.4,r=110*(1-t);return{x:Math.cos(a)*r,y:Math.sin(a)*r};}),
Chaos:Array.from({length:11},(_,i)=>{const a=-Math.PI/2+i*Math.PI/5,r=i%2===0?110:48;return{x:Math.cos(a)*r,y:Math.sin(a)*r};})
};
test('recognizes all five one-stroke spell templates',()=>{for(const [name,points] of Object.entries(samples)){const r=recognizeGesture(points);assert.equal(r?.spell,name,name+' should be recognized');assert.ok(r.confidence>=.62);}});
test('rejects short strokes and straight lines',()=>{assert.equal(recognizeGesture([{x:0,y:0},{x:4,y:0},{x:8,y:0}]),null);const line=Array.from({length:30},(_,i)=>({x:i*6,y:i*2}));assert.equal(recognizeGesture(line),null);});

test('recognizes reversed, rotated and scaled versions of every glyph',()=>{
  const angle=.4,scale=1.3,co=Math.cos(angle),si=Math.sin(angle);
  for(const [name,points] of Object.entries(samples)){
    const reversed=recognizeGesture([...points].reverse());
    assert.equal(reversed?.spell,name,name+' should work in reverse');
    const transformed=points.map(p=>({x:300+(p.x*co-p.y*si)*scale,y:220+(p.x*si+p.y*co)*scale}));
    const rotated=recognizeGesture(transformed);
    assert.equal(rotated?.spell,name,name+' should survive translation, scale and rotation');
  }
});

test('recognizes hand-drawn glyphs with small pointer jitter and sparse sampling', () => {
  for (const [name, points] of Object.entries(samples)) {
    const jittered = points.map((point, index) => ({
      x: point.x + Math.sin(index * 2.7) * 1.8,
      y: point.y + Math.cos(index * 3.1) * 1.8
    }));
    assert.equal(recognizeGesture(jittered)?.spell, name, name + ' should tolerate pointer jitter');

    // Curved templates have many samples to thin out; polygonal runes already
    // use their deliberate corner points as the minimal meaningful path.
    const sparse = name === 'Fireball' || name === 'Gravity'
      ? points.filter((_, index) => index % 2 === 0 || index === points.length - 1)
      : points;
    assert.equal(recognizeGesture(sparse)?.spell, name, name + ' should tolerate sparse samples');
  }
});

test('closed glyphs reject an unfinished loop instead of casting on an open arc', () => {
  const unfinishedCircle = samples.Fireball.slice(0, 55);
  const result = recognizeGesture(unfinishedCircle);
  assert.notEqual(result?.spell, 'Fireball');
});

test('recognition ignores invalid and duplicate pointer samples', () => {
  const noisyInput = [
    ...samples.Fireball.slice(0, 20),
    null,
    { x: Number.NaN, y: 20 },
    ...samples.Fireball.slice(19)
  ];
  assert.equal(recognizeGesture(noisyInput)?.spell, 'Fireball');
  assert.equal(recognizeGesture([{ x: 1, y: 1 }, null, { x: 2, y: 2 }]), null);
});

test('closed glyphs can start at any point around the shape', () => {
  for (const name of ['Frost', 'Chaos']) {
    const points = samples[name];
    const unique = points.slice(0, -1);
    for (const offset of [1, 2, Math.floor(unique.length / 2), unique.length - 2]) {
      const rotated = [
        ...unique.slice(offset),
        ...unique.slice(0, offset),
        unique[offset]
      ];
      assert.equal(
        recognizeGesture(rotated)?.spell,
        name,
        name + ' should recognize a loop started at point ' + offset
      );
    }
  }
});

test('closed glyphs tolerate a small mouse release gap but reject an unfinished loop', () => {
  const almostClosed = samples.Fireball.slice(0, 60);
  assert.equal(recognizeGesture(almostClosed)?.spell, 'Fireball');

  const unfinished = samples.Fireball.slice(0, 56);
  assert.notEqual(recognizeGesture(unfinished)?.spell, 'Fireball');
});
