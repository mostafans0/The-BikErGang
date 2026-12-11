// Acceptance and edge-case tests for the advanced feature: the deterministic
// fit + look engine behind the Virtual Fitting Room
// (src/features/fitting-room/fit.ts). The same module runs in the browser and
// on the server, so these tests cover both.
//
//   npm test
//
// Each test names the acceptance criterion (AC) it checks; the criteria are
// listed in docs/milestone-2/phase4-advanced-feature-report.md.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { assessOutfit, closestProductSize, engineSize, idealSizeFor, inProductSizes } from '../../src/features/fitting-room/fit.ts'
import type { AvatarProfile, OutfitPiece, Size } from '../../src/features/fitting-room/types.ts'

const body = (over: Partial<AvatarProfile> = {}): AvatarProfile => ({
  heightCm: 180, shoulderCm: 45, chestCm: 100, waistCm: 86, hipCm: 98, inseamCm: 81, torsoCm: 58, sleeveCm: 61,
  appearance: { skinTone: '#c69c7f', build: 'regular' }, confidence: 1, notes: [], source: 'manual', ...over,
})
const piece = (slot: OutfitPiece['slot'], size: Size, color = '#17191d'): OutfitPiece => ({ slot, name: `${slot} test`, color, size })
// A full outfit in the sizes a 180 cm / chest 100 / waist 86 rider needs.
const FULL: OutfitPiece[] = [piece('jacket', 'M'), piece('pants', 'M'), piece('gloves', 'L'), piece('boots', 'L')]

describe('AC1 — the ideal size follows the body measurement for each garment type', () => {
  test('jackets size from the chest, at each band boundary', () => {
    const cases: [number, Size][] = [[85, 'XS'], [86, 'S'], [93, 'S'], [94, 'M'], [101, 'M'], [102, 'L'], [109, 'L'], [110, 'XL'], [118, 'XL'], [119, 'XXL']]
    for (const [chest, want] of cases) assert.equal(idealSizeFor('jacket', body({ chestCm: chest })), want, `chest ${chest}`)
  })
  test('trousers size from the waist, at each band boundary', () => {
    const cases: [number, Size][] = [[73, 'XS'], [74, 'S'], [81, 'S'], [82, 'M'], [89, 'M'], [90, 'L'], [98, 'L'], [99, 'XL'], [107, 'XL'], [108, 'XXL']]
    for (const [waist, want] of cases) assert.equal(idealSizeFor('pants', body({ waistCm: waist })), want, `waist ${waist}`)
  })
  test('helmet, gloves and boots size from overall frame (height)', () => {
    const cases: [number, Size][] = [[161, 'S'], [162, 'M'], [171, 'M'], [172, 'L'], [181, 'L'], [182, 'XL'], [191, 'XL'], [192, 'XXL']]
    for (const [h, want] of cases) for (const slot of ['helmet', 'gloves', 'boots'] as const) assert.equal(idealSizeFor(slot, body({ heightCm: h })), want, `${slot} at ${h} cm`)
  })
  test('the same body can need different sizes for different garments', () => {
    const p = body({ chestCm: 112, waistCm: 80 }) // broad chest, trim waist
    assert.equal(idealSizeFor('jacket', p), 'XL')
    assert.equal(idealSizeFor('pants', p), 'S')
  })
})

describe('AC2 — each piece gets a tight / good / loose verdict and the size to buy', () => {
  test('the right size is "good"; one too small is "tight"; one too big is "loose"', () => {
    const verdict = (size: Size) => assessOutfit(body(), [piece('jacket', size)]).pieces[0]
    assert.equal(verdict('M').verdict, 'good')
    assert.equal(verdict('S').verdict, 'tight')
    assert.equal(verdict('L').verdict, 'loose')
    assert.equal(verdict('S').idealSize, 'M')
    assert.equal(verdict('S').delta, -1)
  })
  test('every verdict comes with advice naming the piece', () => {
    for (const size of ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const) {
      const p = assessOutfit(body(), [piece('jacket', size)]).pieces[0]
      assert.match(p.note, /^Jacket /)
    }
  })
})

describe('AC3 — the fit score falls as sizes get further from ideal', () => {
  const fit = (size: Size) => assessOutfit(body(), [piece('jacket', size)]).fitScore
  test('perfect size scores 100, and the score never rises as the error grows', () => {
    assert.equal(fit('M'), 100)
    assert.ok(fit('L') < fit('M'))
    assert.ok(fit('XL') < fit('L'))
    assert.ok(fit('XXL') < fit('XL'))
  })
  test('too small and too big by the same amount score the same', () => {
    assert.equal(fit('S'), fit('L'))
  })
  test('the fit score is the average over the worn pieces', () => {
    const one = assessOutfit(body(), [piece('jacket', 'M'), piece('pants', 'M')]).fitScore
    const mixed = assessOutfit(body(), [piece('jacket', 'M'), piece('pants', 'XXL')]).fitScore
    assert.equal(one, 100)
    assert.ok(mixed > 50 && mixed < 100)
  })
})

describe('AC4 — the look score rewards a complete, colour-coherent outfit', () => {
  test('a full four-piece outfit scores higher than a partial one, and lists what is missing', () => {
    const full = assessOutfit(body(), FULL)
    const partial = assessOutfit(body(), FULL.slice(0, 2))
    assert.deepEqual(full.missing, [])
    assert.deepEqual(partial.missing.sort(), ['boots', 'gloves'])
    assert.ok(full.lookScore > partial.lookScore)
  })
  test('three competing colours score lower than one accent on neutrals', () => {
    const neutral = assessOutfit(body(), [piece('jacket', 'M', '#17191d'), piece('pants', 'M', '#474c54'), piece('gloves', 'L', '#c0392b'), piece('boots', 'L', '#17191d')])
    const clash = assessOutfit(body(), [piece('jacket', 'M', '#c0392b'), piece('pants', 'M', '#2f9e44'), piece('gloves', 'L', '#2f4a7a'), piece('boots', 'L', '#cdd94a')])
    assert.ok(neutral.lookScore > clash.lookScore)
    assert.match(clash.paletteNote, /competing|contrast/i)
  })
  test('a helmet does not count toward "complete" (it is optional in the sim)', () => {
    assert.deepEqual(assessOutfit(body(), [...FULL, piece('helmet', 'L')]).missing, [])
  })
})

describe('AC5 — overall score and grade', () => {
  test('a complete, well-fitting, coherent outfit earns an A', () => {
    const a = assessOutfit(body(), FULL)
    assert.equal(a.fitScore, 100)
    assert.equal(a.grade, 'A')
    assert.match(a.verdictLine, /Dialled in/)
  })
  test('overall is the documented 60/40 blend of fit and look', () => {
    for (const outfit of [FULL, FULL.slice(0, 1), [piece('jacket', 'XXL'), piece('pants', 'XS')]]) {
      const a = assessOutfit(body(), outfit)
      assert.equal(a.overall, Math.round(a.fitScore * 0.6 + a.lookScore * 0.4))
    }
  })
  test('grades follow the documented cut-offs', () => {
    const grade = (o: OutfitPiece[]) => assessOutfit(body(), o)
    for (const a of [grade(FULL), grade([piece('jacket', 'XXL')]), grade([piece('jacket', 'XXL'), piece('pants', 'XS'), piece('gloves', 'XS'), piece('boots', 'XS')])]) {
      const want = a.overall >= 85 ? 'A' : a.overall >= 70 ? 'B' : a.overall >= 55 ? 'C' : a.overall >= 35 ? 'D' : 'F'
      assert.equal(a.grade, want)
    }
  })
})

describe('AC6 — deterministic: the same input always gives the same result', () => {
  test('repeated assessments are identical, and inputs are not modified', () => {
    const p = body()
    const outfit = FULL.map((x) => ({ ...x }))
    const before = JSON.stringify({ p, outfit })
    const first = assessOutfit(p, outfit)
    for (let i = 0; i < 25; i++) assert.deepEqual(assessOutfit(p, outfit), first)
    assert.equal(JSON.stringify({ p, outfit }), before)
  })
  test('the order of the pieces does not change the scores', () => {
    const a = assessOutfit(body(), FULL)
    const b = assessOutfit(body(), [...FULL].reverse())
    assert.deepEqual([a.fitScore, a.lookScore, a.overall, a.grade], [b.fitScore, b.lookScore, b.overall, b.grade])
  })
})

describe('edge cases', () => {
  test('an empty outfit scores 0 for fit and lists every core piece as missing', () => {
    const a = assessOutfit(body(), [])
    assert.equal(a.fitScore, 0)
    assert.equal(a.pieces.length, 0)
    assert.equal(a.missing.length, 4)
    assert.ok(Number.isFinite(a.overall) && a.overall >= 0 && a.overall <= 100)
  })
  test('extreme bodies stay inside the size range (no out-of-range size)', () => {
    const tiny = body({ heightCm: 120, chestCm: 60, waistCm: 50 })
    const huge = body({ heightCm: 220, chestCm: 170, waistCm: 170 })
    assert.equal(idealSizeFor('jacket', tiny), 'XS')
    assert.equal(idealSizeFor('pants', tiny), 'XS')
    assert.equal(idealSizeFor('boots', tiny), 'S') // frame sizing starts at S
    for (const slot of ['jacket', 'pants', 'boots', 'gloves', 'helmet', 'back'] as const) assert.equal(idealSizeFor(slot, huge), 'XXL')
  })
  test('scores are always whole numbers from 0 to 100', () => {
    const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const
    for (const js of sizes) for (const ps of sizes) {
      const a = assessOutfit(body(), [piece('jacket', js), piece('pants', ps)])
      for (const v of [a.fitScore, a.lookScore, a.overall]) assert.ok(Number.isInteger(v) && v >= 0 && v <= 100)
    }
  })
  test('a single-colour outfit is treated as coherent, not penalised', () => {
    const a = assessOutfit(body(), [piece('jacket', 'M', '#1f2a44')])
    assert.match(a.paletteNote, /single-tone/)
  })
})

describe('AC7 — real product size systems (letters, and EU sizes for boots)', () => {
  test('EU boot sizes map onto the engine scale in two-size bands', () => {
    const cases: [string, Size | null][] = [['38', 'XS'], ['39', 'S'], ['40', 'S'], ['41', 'M'], ['42', 'M'], ['43', 'L'], ['44', 'L'], ['45', 'XL'], ['46', 'XL'], ['47', 'XXL']]
    for (const [eu, want] of cases) assert.equal(engineSize(eu), want, `EU ${eu}`)
    assert.equal(engineSize('L'), 'L')
  })
  test('unknown or malformed sizes are rejected, not guessed', () => {
    for (const bad of ['', 'XXXL', '4', '444', '4x', 'large', '12', '99']) assert.equal(engineSize(bad), null, JSON.stringify(bad))
  })
  test('the closest stocked size is chosen, in the product’s own size system', () => {
    assert.equal(closestProductSize('XL', ['39', '40', '41', '42', '43', '44', '45']), '45')
    assert.equal(closestProductSize('XL', ['39', '40', '41']), '41') // XL not stocked → nearest below
    assert.equal(closestProductSize('XL', ['XS', 'S', 'M', 'L']), 'L')
    assert.equal(closestProductSize('M', ['XS', 'S', 'M', 'L']), 'M')
    assert.equal(closestProductSize('M', []), 'M') // nothing to choose from → the ideal itself
  })
  test('advice is phrased in the product’s own sizes', () => {
    assert.equal(inProductSizes('L', ['39', '40', '41', '42', '43', '44', '45']), '43–44')
    assert.equal(inProductSizes('XL', ['39', '40', '41', '42', '43', '44', '45']), '45')
    assert.equal(inProductSizes('L', ['S', 'M', 'L']), 'L')
    assert.equal(inProductSizes('XXL', ['39', '40']), 'XXL') // not stocked at all → the engine size
  })
})
