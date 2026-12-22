import { describe, it, expect } from 'vitest'
import { computeInsights } from '@uniqu/core'
import { parseUrl, splitUrlSegments } from './parse-url'

describe('parseUrl – happy-path filters', () => {
  it('simple equality / numeric inference', () => {
    const r = parseUrl('age=25&status=ACTIVE')
    expect(r.filter).toEqual({ age: 25, status: 'ACTIVE' })
  })

  it('only controls', () => {
    const r = parseUrl('$select=name')
    expect(r).toMatchInlineSnapshot(`
      {
        "controls": {
          "$select": [
            "name",
          ],
        },
        "filter": {},
        "insights": Map {
          "name" => Set {
            "$select",
          },
        },
      }
    `)
  })

  it('hex strings (e.g. MongoDB ObjectId) as filter values', () => {
    const r = parseUrl('taskId=69aca32e434504011457636c&tagId=69aca32e434504011457636d')
    expect(r.filter).toEqual({
      taskId: '69aca32e434504011457636c',
      tagId: '69aca32e434504011457636d',
    })
  })

  it('simple equality for props with dots', () => {
    const r = parseUrl('client.age=25&items.0.status=ACTIVE')
    expect(r.filter).toEqual({
      'client.age': 25,
      'items.0.status': 'ACTIVE',
    })
  })

  it('greater / less comparisons', () => {
    const r = parseUrl('age>=18&price<99.99')
    expect(r.filter).toEqual({
      age: { $gte: 18 },
      price: { $lt: 99.99 },
    })
  })

  it('regex operator', () => {
    const r = parseUrl('name~=/^Jo/i')
    expect(r.filter).toEqual({ name: { $regex: '/^Jo/i' } })
  })

  it('strings with space', () => {
    const r = parseUrl('name=John%20Doe')
    expect(r.filter).toEqual({ name: 'John Doe' })
  })

  it('in / nin lists', () => {
    const r = parseUrl('role{Admin,Editor}&status!{Draft,Deleted}')
    expect(r.filter).toEqual({
      role: { $in: ['Admin', 'Editor'] },
      status: { $nin: ['Draft', 'Deleted'] },
    })
  })

  it('between (exclusive)', () => {
    const r = parseUrl('25<age<35')
    expect(r.filter).toEqual({ age: { $gt: 25, $lt: 35 } })
  })

  it('AND via & and OR via ^ (precedence)', () => {
    const q = 'age>25^score>550&status=VIP'
    const r = parseUrl(q)
    expect(r.filter).toEqual({
      $or: [
        { age: { $gt: 25 } },
        { score: { $gt: 550 }, status: 'VIP' },
      ],
    })
  })

  it('grouped parentheses overriding precedence', () => {
    const q = '(age>25&score>550)^status=VIP'
    const r = parseUrl(q)
    expect(r.filter).toEqual({
      $or: [
        { age: { $gt: 25 }, score: { $gt: 550 } },
        { status: 'VIP' },
      ],
    })
  })
})

describe('parseUrl – repeated operator on one field', () => {
  it('keeps every clause of a same-field equality clash', () => {
    expect(parseUrl('status=A&status=B').filter).toEqual({
      $and: [{ status: 'A' }, { status: 'B' }],
    })
  })

  it('keeps every clause of a same-operator comparison clash', () => {
    expect(parseUrl('a>1&a>2').filter).toEqual({ $and: [{ a: { $gt: 1 } }, { a: { $gt: 2 } }] })
  })

  it('keeps the other fields merged around the clash', () => {
    expect(parseUrl('status=A&x=1&status=B&y=2').filter).toEqual({
      $and: [{ status: 'A', x: 1 }, { status: 'B', y: 2 }],
    })
  })

  it('still merges different operators on one field', () => {
    expect(parseUrl('a>1&a<5').filter).toEqual({ a: { $gt: 1, $lt: 5 } })
  })
})

describe('splitUrlSegments', () => {
  it('splits on top-level & only, keeping groups whole', () => {
    expect(splitUrlSegments('a=1&(b=2&c=3)^(d=4&e=5)&$limit=5')).toEqual([
      'a=1',
      '(b=2&c=3)^(d=4&e=5)',
      '$limit=5',
    ])
  })

  it('keeps empty segments and does not decode', () => {
    expect(splitUrlSegments('&a=%20&')).toEqual(['', 'a=%20', ''])
  })

  it('stays linear on a long run of quotes that never close', () => {
    const body = `(${"\\'".repeat(200_000)})`
    const started = performance.now()
    expect(splitUrlSegments(`${body}&b=2`)).toEqual([body, 'b=2'])
    // the same run opened by a quote at a token start, which scans to the end once
    const opened = `(a='${"\\'".repeat(200_000)})`
    expect(splitUrlSegments(`${opened}&b=2`)).toEqual([opened, 'b=2'])
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('parseUrl – projection / options keywords', () => {
  it('$select include produces array', () => {
    const r = parseUrl('$select=firstName,lastName&age>=18')
    expect(r.controls.$select).toEqual(['firstName', 'lastName'])
    expect((r.filter as Record<string, unknown>).age).toEqual({ $gte: 18 })
  })

  it('$select exclude produces object', () => {
    const r = parseUrl('$select=-password,-client.ssn&status=ACTIVE')
    expect(r.controls.$select).toEqual({ password: 0, 'client.ssn': 0 })
  })

  it('$select mixed (include + exclude) produces object', () => {
    const r = parseUrl('$select=name,email,-password&status=ACTIVE')
    expect(r.controls.$select).toEqual({ name: 1, email: 1, password: 0 })
  })

  it('order, limit, skip', () => {
    const r = parseUrl('$order=-createdAt,score&$limit=20&$skip=40')
    expect(r.controls).toEqual({
      $sort: { createdAt: -1, score: 1 },
      $limit: 20,
      $skip: 40,
    })
  })

  it('$count flag', () => {
    const r = parseUrl('$count&status=ACTIVE')
    expect(r.controls.$count).toBe(true)
  })
})

describe('parseUrl – exists helpers', () => {
  it('$exists positive list', () => {
    const r = parseUrl('$exists=client.phone,client.address')
    expect(r.filter).toEqual({
      'client.phone': { $exists: true },
      'client.address': { $exists: true },
    })
  })

  it('$!exists negative list', () => {
    const r = parseUrl('$!exists=meta.deletedAt')
    expect(r.filter).toEqual({ 'meta.deletedAt': { $exists: false } })
  })
})

describe('parseUrl – literal typing edge-cases', () => {
  it('numeric vs string with quotes', () => {
    const r = parseUrl("code='25'&limit=25")
    expect((r.filter as Record<string, unknown>).code).toBe('25')
    expect((r.filter as Record<string, unknown>).limit).toBe(25)
  })

  it('boolean vs string', () => {
    const r = parseUrl("flag=true&label='true'")
    expect((r.filter as Record<string, unknown>).flag).toBe(true)
    expect((r.filter as Record<string, unknown>).label).toBe('true')
  })

  it('null vs string', () => {
    const r = parseUrl("deleted=null&note='null'")
    expect((r.filter as Record<string, unknown>).deleted).toBeNull()
    expect((r.filter as Record<string, unknown>).note).toBe('null')
  })

  it('escaped quote inside quoted string', () => {
    const r = parseUrl("name='John\\'s'")
    expect((r.filter as Record<string, unknown>).name).toBe("John's")
  })

  it('escaped backslash inside quoted string', () => {
    const r = parseUrl("path='a\\\\b'")
    expect((r.filter as Record<string, unknown>).path).toBe('a\\b')
  })

  it('leading-zero number treated as string', () => {
    const r = parseUrl('code=007')
    expect((r.filter as Record<string, unknown>).code).toBe('007')
  })

  it('bare word with interior hyphens is a string', () => {
    expect(parseUrl('status=in-progress').filter).toEqual({ status: 'in-progress' })
    expect(parseUrl('status!=in-progress&id=a1b2-c3d4-e5').filter).toEqual({
      status: { $ne: 'in-progress' },
      id: 'a1b2-c3d4-e5',
    })
    expect(parseUrl('status{in-progress,on-hold}^x=a--b').filter).toEqual({
      $or: [{ status: { $in: ['in-progress', 'on-hold'] } }, { x: 'a--b' }],
    })
    expect(parseUrl('ticket=$some(status=in-progress)').filter).toEqual({
      ticket: { $some: { status: 'in-progress' } },
    })
  })

  it('bare dates and digit-led hyphenated words are strings, numbers stay numbers', () => {
    expect(parseUrl('d>=2026-01-01&d<2026-02-01').filter).toEqual({
      d: { $gte: '2026-01-01', $lt: '2026-02-01' },
    })
    expect(parseUrl('2026-01-01<=d<2026-02-01').filter).toEqual({
      d: { $gte: '2026-01-01', $lt: '2026-02-01' },
    })
    expect(parseUrl('a=5-3&b=1e-5').filter).toEqual({ a: '5-3', b: '1e-5' })
    expect(parseUrl('a=-5&b>=-3.5&c=0').filter).toEqual({ a: -5, b: { $gte: -3.5 }, c: 0 })
    expect(parseUrl('-5<a<-1').filter).toEqual({ a: { $gt: -5, $lt: -1 } })
  })

  it('bare local date-times (hour labels) are strings', () => {
    expect(parseUrl('h=2026-03-29T14:00').filter).toEqual({ h: '2026-03-29T14:00' })
    expect(parseUrl('h>=2026-03-29T14:00:30&h<2026-03-29T16:00').filter).toEqual({
      h: { $gte: '2026-03-29T14:00:30', $lt: '2026-03-29T16:00' },
    })
    expect(parseUrl('2026-03-29T14:00<=h<2026-03-29T16:00').filter).toEqual({
      h: { $gte: '2026-03-29T14:00', $lt: '2026-03-29T16:00' },
    })
    expect(parseUrl('h{2026-03-29T14:00,2026-03-29T15:00}&t=$some(h=2026-03-29T14:00)').filter).toEqual({
      h: { $in: ['2026-03-29T14:00', '2026-03-29T15:00'] },
      t: { $some: { h: '2026-03-29T14:00' } },
    })
    expect(parseUrl('$having=h>2026-03-29T14:00').controls.$having).toEqual({ h: { $gt: '2026-03-29T14:00' } })
    // Any other shape with `:` must be quoted.
    for (const q of ['h=2026-03-29T14:00:00.000Z', 'h=2026-03-29T14:00Z', 'h=2026-03-29T4:00', 'h=a:b']) {
      expect(() => parseUrl(q), q).toThrow(SyntaxError)
    }
    expect(parseUrl("h='2026-03-29T14:00:00.000Z'").filter).toEqual({ h: '2026-03-29T14:00:00.000Z' })
  })

  it('hyphenated words next to spaces stay multi-word strings', () => {
    expect(parseUrl('a=in-progress now').filter).toEqual({ a: 'in-progress now' })
    expect(parseUrl('a=say in-progress').filter).toEqual({ a: 'say in-progress' })
  })

  it('words that start with a literal keyword or number are strings', () => {
    expect(parseUrl('a=nullable&b=trueish&c=falsehood&d=1.5.3').filter).toEqual({
      a: 'nullable',
      b: 'trueish',
      c: 'falsehood',
      d: '1.5.3',
    })
    expect(parseUrl('a=null&b=true&c=1.5').filter).toEqual({ a: null, b: true, c: 1.5 })
  })

  it('leading / trailing hyphens and hyphenated field names are still rejected', () => {
    expect(() => parseUrl('a=-x')).toThrow(SyntaxError)
    expect(() => parseUrl('a=x-')).toThrow(SyntaxError)
    expect(() => parseUrl('my-field=1')).toThrow(SyntaxError)
    expect(() => parseUrl('$exists=my-field')).toThrow(SyntaxError)
  })

  it('regex flags preserved', () => {
    const r = parseUrl('name~=/^a.+z/im')
    expect((r.filter as Record<string, unknown>).name).toEqual({
      $regex: '/^a.+z/im',
    })
  })
})

describe('parseUrl – number literals a double would round stay text', () => {
  const x = (literal: string) => (parseUrl(`x=${literal}`).filter as Record<string, unknown>).x

  // Why: 2^53 − 1 is the last integer a double holds unambiguously; it must stay a number.
  it('the safe-integer edges are numbers', () => {
    expect(x('9007199254740991')).toBe(9007199254740991)
    expect(x('-9007199254740991')).toBe(-9007199254740991)
  })

  // Why: a double rounds `9007199254740993` to …992. 2^53 itself is text as well: it is also
  // what 2^53 + 1 rounds to, and a 64-bit field needs a value it can trust.
  it('integers beyond ±(2^53 − 1) keep their text', () => {
    for (const s of [
      '9007199254740992',
      '9007199254740993',
      '-9007199254740992',
      '-9223372036854775808',
      '9223372036854775807',
      '100000000000000000000',
    ]) {
      expect(x(s)).toBe(s)
    }
  })

  // Why: any 15 significant digits survive a double, and a 16-digit literal survives when the
  // number reads back as the same digits; only one a double changes keeps its text.
  it('15 significant digits are a number; more stay text when the number would change them', () => {
    expect(x('123456789012345')).toBe(123456789012345)
    expect(x('0.123456789012345')).toBe(0.123456789012345)
    expect(x('-1234567890.12345')).toBe(-1234567890.12345)
    expect(x('1234567890123456')).toBe(1234567890123456)
    expect(x('0.1234567890123456')).toBe(0.1234567890123456)
    expect(x('0.30000000000000004')).toBe(0.30000000000000004)
    expect(x('9.999999999999999')).toBe('9.999999999999999')
    expect(x('0.12345678901234567')).toBe('0.12345678901234567')
  })

  // Why: a decimal written with many digits must reach the consumer exactly as typed.
  it('decimals with many digits keep their text, as written', () => {
    for (const s of [
      '12345678901234567.89',
      '-12345678901234567.89',
      '0.1000000000000000055511151231257827',
      '12345.000000000000001',
      '9007199254740993.000',
    ]) {
      expect(x(s)).toBe(s)
    }
  })

  // Why: trailing fraction zeros and leading zeros of a small fraction carry no digits a double
  // could lose, so these are ordinary numbers.
  it('trailing fraction zeros and small magnitudes do not count as digits', () => {
    expect(x('1.50')).toBe(1.5)
    expect(x('1.5000000000000000000')).toBe(1.5)
    expect(x('7.0000000000000000')).toBe(7)
    expect(x('0.000000000000000001')).toBe(1e-18)
    expect(x('0.0000000000000002220446049250313')).toBe(Number.EPSILON)
  })

  // Why: a double cannot keep the digits of a literal that underflows to 0 or of a subnormal past
  // its precision; one whose digits survive stays a number.
  it('below the normal double range, only a literal that reads back is a number', () => {
    const tiny = (zeros: number, digits: string) => `0.${'0'.repeat(zeros)}${digits}`
    expect(x(tiny(400, '1'))).toBe(tiny(400, '1'))
    expect(x(tiny(320, '123456789'))).toBe(tiny(320, '123456789'))
    expect(x(tiny(320, '1'))).toBe(Number(tiny(320, '1')))
  })

  // Why: short literals (sign included) are always ordinary numbers.
  it('ordinary literals are numbers', () => {
    expect(parseUrl('a=42&b=-3.14&c=0&d=-0.25&e=1.5').filter).toEqual({ a: 42, b: -3.14, c: 0, d: -0.25, e: 1.5 })
    expect(Object.is(x('-0'), -0)).toBe(true)
  })

  // Why: the grammar has no exponent, so these are bare words.
  it('exponent notation stays a string', () => {
    expect(parseUrl('a=1e5&b=1e21&c=1.5e-7').filter).toEqual({ a: '1e5', b: '1e21', c: '1.5e-7' })
  })

  // Why: a quoted literal is always text, whatever its digits.
  it('quoted numbers stay strings', () => {
    expect(parseUrl("a='42'&b='9007199254740993'&c='0.30000000000000004'").filter).toEqual({
      a: '42',
      b: '9007199254740993',
      c: '0.30000000000000004',
    })
  })

  // Why: every literal position goes through the same rule.
  it('applies in lists, ranges, comparisons, relational predicates and $having', () => {
    expect(parseUrl('id{9007199254740993,5}').filter).toEqual({ id: { $in: ['9007199254740993', 5] } })
    expect(parseUrl('id!{9007199254740993}').filter).toEqual({ id: { $nin: ['9007199254740993'] } })
    expect(parseUrl('9007199254740993<id<=9223372036854775807').filter).toEqual({
      id: { $gt: '9007199254740993', $lte: '9223372036854775807' },
    })
    expect(parseUrl('id!=9007199254740993&n>=12345678901234567.89').filter).toEqual({
      id: { $ne: '9007199254740993' },
      n: { $gte: '12345678901234567.89' },
    })
    expect(parseUrl('order=$some(id=9007199254740993)').filter).toEqual({ order: { $some: { id: '9007199254740993' } } })
    expect(parseUrl('$groupBy=g&$select=g,sum(v):total&$having=total>9007199254740993').controls.$having).toEqual({
      total: { $gt: '9007199254740993' },
    })
  })
})

describe('parseUrl – error cases', () => {
  it('double equals should throw', () => {
    expect(() => parseUrl('name==John')).toThrow()
  })

  it('unbalanced parentheses should throw', () => {
    expect(() => parseUrl('(age>25&score>550')).toThrow()
  })

  it('unknown $keyword should pass through', () => {
    expect(() => parseUrl('$foo=bar')).not.toThrow()
    expect(parseUrl('$foo=bar')).toEqual({
      filter: {},
      controls: { $foo: 'bar' },
      insights: new Map(),
    })
  })
})

describe('parseUrl – kitchen-sink query', () => {
  it('parses full-feature query correctly', () => {
    const big =
      `$select=firstName,-client.ssn` +
      `&$order=-createdAt,score` +
      `&$limit=50&$skip=10` +
      `&$count` +
      `&$exists=client.phone` +
      `&$!exists=deletedAt` +
      `&` +
      `client.age>=18&client.age<=30&` +
      `status!=DELETED&` +
      `name~=/^Jo/i&` +
      `role{Admin,Editor}&` +
      `category!{obsolete,temp}&` +
      `25<height<35` +
      `^` +
      `score>550&` +
      `price>50&price<100` +
      `&$!exists=deletedFrom`

    const expected = {
      $or: [
        {
          deletedAt: { $exists: false },
          'client.phone': { $exists: true },
          'client.age': { $gte: 18, $lte: 30 },
          status: { $ne: 'DELETED' },
          name: { $regex: '/^Jo/i' },
          role: { $in: ['Admin', 'Editor'] },
          category: { $nin: ['obsolete', 'temp'] },
          height: { $gt: 25, $lt: 35 },
        },
        {
          score: { $gt: 550 },
          price: { $gt: 50, $lt: 100 },
          deletedFrom: { $exists: false },
        },
      ],
    }

    const r = parseUrl(big)

    expect(r.controls).toEqual({
      $select: { firstName: 1, 'client.ssn': 0 },
      $sort: { createdAt: -1, score: 1 },
      $limit: 50,
      $skip: 10,
      $count: true,
    })

    expect(r.filter).toEqual(expected)
  })

  it('parses full-feature query correctly v2', () => {
    const big =
      `$select=firstName,-client.ssn` +
      `&$order=-createdAt,score` +
      `&$limit=50&$skip=10` +
      `&$count` +
      `&$exists=client.phone` +
      `&$!exists=deletedAt` +
      `&` +
      `age>=18&age<=30` +
      `&(` +
      `status!=DELETED^` +
      `name~=/^Jo/i^` +
      `role{Admin,Editor}` +
      `)&` +
      `category!{obsolete,temp}&` +
      `25<height<35` +
      `^` +
      `score>550&` +
      `price>50&price<100` +
      `&$!exists=deletedFrom`

    const expected = {
      $or: [
        {
          $and: [
            {
              $or: [
                { status: { $ne: 'DELETED' } },
                { name: { $regex: '/^Jo/i' } },
                { role: { $in: ['Admin', 'Editor'] } },
              ],
            },
            {
              'client.phone': { $exists: true },
              deletedAt: { $exists: false },
              age: { $gte: 18, $lte: 30 },
              category: { $nin: ['obsolete', 'temp'] },
              height: { $gt: 25, $lt: 35 },
            },
          ],
        },
        {
          score: { $gt: 550 },
          price: { $gt: 50, $lt: 100 },
          deletedFrom: { $exists: false },
        },
      ],
    }

    const r = parseUrl(big)

    expect(r.controls).toEqual({
      $select: { firstName: 1, 'client.ssn': 0 },
      $sort: { createdAt: -1, score: 1 },
      $limit: 50,
      $skip: 10,
      $count: true,
    })

    expect(r.filter).toEqual(expected)

    expect(r.insights).toMatchInlineSnapshot(`
      Map {
        "status" => Set {
          "$ne",
        },
        "name" => Set {
          "$regex",
        },
        "role" => Set {
          "$in",
        },
        "client.phone" => Set {
          "$exists",
        },
        "deletedAt" => Set {
          "$exists",
        },
        "age" => Set {
          "$gte",
          "$lte",
        },
        "category" => Set {
          "$nin",
        },
        "height" => Set {
          "$gt",
          "$lt",
        },
        "score" => Set {
          "$gt",
          "$order",
        },
        "price" => Set {
          "$gt",
          "$lt",
        },
        "deletedFrom" => Set {
          "$exists",
        },
        "firstName" => Set {
          "$select",
        },
        "client.ssn" => Set {
          "$select",
        },
        "createdAt" => Set {
          "$order",
        },
      }
    `)
  })
})

describe('parseUrl – $not operator', () => {
  it('simple !(expr)', () => {
    const r = parseUrl('!(age>18&status=active)')
    expect(r.filter).toEqual({
      $not: { age: { $gt: 18 }, status: 'active' },
    })
  })

  it('$not combined with AND', () => {
    const r = parseUrl('!(role{Guest,Anonymous})&age>=18')
    expect(r.filter).toEqual({
      $and: [
        { $not: { role: { $in: ['Guest', 'Anonymous'] } } },
        { age: { $gte: 18 } },
      ],
    })
  })

  it('$not wrapping OR', () => {
    const r = parseUrl('!(status=DELETED^status=ARCHIVED)')
    expect(r.filter).toEqual({
      $not: {
        $or: [{ status: 'DELETED' }, { status: 'ARCHIVED' }],
      },
    })
  })

  it('$not in OR branch', () => {
    const r = parseUrl('age>25^!(status=DELETED)')
    expect(r.filter).toEqual({
      $or: [
        { age: { $gt: 25 } },
        { $not: { status: 'DELETED' } },
      ],
    })
  })

  it('nested $not', () => {
    const r = parseUrl('!(!(age>18))')
    expect(r.filter).toEqual({
      $not: { $not: { age: { $gt: 18 } } },
    })
  })

  it('$not captures insights for inner fields', () => {
    const r = parseUrl('!(age>18&name~=/^Jo/i)')
    expect(r.insights.get('age')).toEqual(new Set(['$gt']))
    expect(r.insights.get('name')).toEqual(new Set(['$regex']))
  })
})

describe('parseUrl – percent-encoded literals', () => {
  it('decodes quoted strings with spaces / %xx', () => {
    const q = "name=%27John%20Doe%27&note=%27text%20with%20spaces%27"
    const r = parseUrl(q)
    expect(r.filter).toEqual({
      name: 'John Doe',
      note: 'text with spaces',
    })
  })

  it('decodes an encoded regex literal', () => {
    const r = parseUrl('name~=%2F%5EJo%2Fi')
    expect(r.filter).toEqual({ name: { $regex: '/^Jo/i' } })
  })
})

describe('parseUrl – $with relation loading', () => {
  it('single relation', () => {
    const r = parseUrl('$with=posts')
    expect(r.controls.$with).toEqual([{ name: 'posts', filter: {}, controls: {} }])
    expect(r.insights.get('posts')).toEqual(new Set(['$with']))
  })

  it('multiple relations', () => {
    const r = parseUrl('$with=posts,comments')
    expect(r.controls.$with).toEqual([
      { name: 'posts', filter: {}, controls: {} },
      { name: 'comments', filter: {}, controls: {} },
    ])
    expect(r.insights.get('posts')).toEqual(new Set(['$with']))
    expect(r.insights.get('comments')).toEqual(new Set(['$with']))
  })

  it('deduplicates relation names', () => {
    const r = parseUrl('$with=posts,posts')
    expect(r.controls.$with).toEqual([{ name: 'posts', filter: {}, controls: {} }])
  })

  it('empty $with value is omitted', () => {
    const r = parseUrl('$with=')
    expect(r.controls.$with).toBeUndefined()
  })

  it('per-relation filter via parens', () => {
    const r = parseUrl('status=active&$with=posts(status=published)')
    expect(r.filter).toEqual({ status: 'active' })
    expect(r.controls.$with).toMatchObject([
      { name: 'posts', filter: { status: 'published' }, controls: {} },
    ])
    expect(r.insights.get('posts')).toEqual(new Set(['$with']))
  })

  it('per-relation sort via parens', () => {
    const r = parseUrl('$with=posts($sort=-createdAt,title)')
    expect(r.controls.$with).toMatchObject([
      { name: 'posts', filter: {}, controls: { $sort: { createdAt: -1, title: 1 } } },
    ])
  })

  it('per-relation limit and skip via parens', () => {
    const r = parseUrl('$with=posts($limit=5&$skip=10)')
    expect(r.controls.$with).toMatchObject([
      { name: 'posts', filter: {}, controls: { $limit: 5, $skip: 10 } },
    ])
  })

  it('per-relation select (include) via parens', () => {
    const r = parseUrl('$with=posts($select=title,createdAt)')
    expect(r.controls.$with).toMatchObject([
      { name: 'posts', filter: {}, controls: { $select: ['title', 'createdAt'] } },
    ])
  })

  it('per-relation select (exclude) via parens', () => {
    const r = parseUrl('$with=posts($select=title,-body)')
    expect(r.controls.$with).toMatchObject([
      { name: 'posts', filter: {}, controls: { $select: { title: 1, body: 0 } } },
    ])
  })

  it('per-relation filter + controls combined', () => {
    const r = parseUrl('$with=posts($sort=-createdAt&$limit=5&status=published)')
    expect(r.controls.$with).toMatchObject([
      {
        name: 'posts',
        filter: { status: 'published' },
        controls: { $sort: { createdAt: -1 }, $limit: 5 },
      },
    ])
  })

  it('nested $with (recursive)', () => {
    const r = parseUrl('$with=posts($with=comments($limit=10))')
    expect(r.controls.$with).toMatchObject([
      {
        name: 'posts',
        filter: {},
        controls: {
          $with: [
            { name: 'comments', filter: {}, controls: { $limit: 10 } },
          ],
        },
      },
    ])
  })

  it('deep nesting with filters', () => {
    const r = parseUrl('$with=posts($with=comments($with=author&status=approved))')
    expect(r.controls.$with).toMatchObject([
      {
        name: 'posts',
        filter: {},
        controls: {
          $with: [
            {
              name: 'comments',
              filter: { status: 'approved' },
              controls: {
                $with: [
                  { name: 'author', filter: {}, controls: {} },
                ],
              },
            },
          ],
        },
      },
    ])
  })

  it('multiple top-level relations with nested $with and filters', () => {
    const r = parseUrl('$with=owner,tasks($with=comments(body~=Great))')
    expect(r.controls.$with).toMatchObject([
      { name: 'owner', filter: {}, controls: {} },
      {
        name: 'tasks',
        filter: {},
        controls: {
          $with: [
            {
              name: 'comments',
              filter: { body: { $regex: 'Great' } },
              controls: {},
            },
          ],
        },
      },
    ])
    // top-level insights bubble with dot-notation
    expect(r.insights.get('owner')).toEqual(new Set(['$with']))
    expect(r.insights.get('tasks')).toEqual(new Set(['$with']))
    expect(r.insights.get('tasks.comments')).toEqual(new Set(['$with']))
    expect(r.insights.get('tasks.comments.body')).toEqual(new Set(['$regex']))

    // each $with block carries its own scoped insights
    const tasks = r.controls.$with![1]
    expect(tasks.insights?.get('comments')).toEqual(new Set(['$with']))
    expect(tasks.insights?.get('comments.body')).toEqual(new Set(['$regex']))

    const comments = tasks.controls.$with![0]
    expect(comments.insights?.get('body')).toEqual(new Set(['$regex']))

    // simple relation has no insights
    expect(r.controls.$with![0].insights).toBeUndefined()
  })

  it('empty parens treated as no sub-query', () => {
    const r = parseUrl('$with=posts()')
    expect(r.controls.$with).toEqual([{ name: 'posts', filter: {}, controls: {} }])
  })

  it('full $with kitchen-sink', () => {
    const r = parseUrl(
      'status=active' +
      '&$with=posts($sort=-createdAt&$limit=5&$select=title,body&status=published),author'
    )
    expect(r.controls.$with).toMatchObject([
      {
        name: 'posts',
        filter: { status: 'published' },
        controls: {
          $sort: { createdAt: -1 },
          $limit: 5,
          $select: ['title', 'body'],
        },
      },
      { name: 'author', filter: {}, controls: {} },
    ])
    expect(r.filter).toEqual({ status: 'active' })
    expect(r.insights.get('posts')).toEqual(new Set(['$with']))
    expect(r.insights.get('author')).toEqual(new Set(['$with']))
  })
})

describe('parseUrl – control words', () => {
  it('supports only control words', () => {
    const r = parseUrl('%24search=test')
    expect(r.controls).toEqual({
      $search: 'test',
    })
  })
})

describe('parseUrl – $groupBy', () => {
  it('single field', () => {
    const r = parseUrl('$groupBy=currency')
    expect(r.controls.$groupBy).toEqual(['currency'])
    expect(r.insights.get('currency')).toEqual(new Set(['$groupBy']))
  })

  it('multiple fields', () => {
    const r = parseUrl('$groupBy=currency,region')
    expect(r.controls.$groupBy).toEqual(['currency', 'region'])
    expect(r.insights.get('currency')).toEqual(new Set(['$groupBy']))
    expect(r.insights.get('region')).toEqual(new Set(['$groupBy']))
  })

  it('empty value is ignored', () => {
    const r = parseUrl('$groupBy=')
    expect(r.controls.$groupBy).toBeUndefined()
  })
})

describe('parseUrl – aggregate functions in $select', () => {
  it('single aggregate', () => {
    const r = parseUrl('$select=sum(amount)')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 'sum_amount' },
    ])
    expect(r.insights.get('amount')).toEqual(new Set(['sum']))
  })

  it('aggregate with explicit alias', () => {
    const r = parseUrl('$select=sum(amount):total')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 'total' },
    ])
  })

  it('count(*)', () => {
    const r = parseUrl('$select=count(*)')
    expect(r.controls.$select).toEqual([
      { $fn: 'count', $field: '*', $as: 'count_star' },
    ])
  })

  it('mixed plain fields and aggregates keep their order', () => {
    const r = parseUrl('$select=sum(amount),currency,count(*)')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 'sum_amount' },
      'currency',
      { $fn: 'count', $field: '*', $as: 'count_star' },
    ])
    expect(r.insights.get('currency')).toEqual(new Set(['$select']))
    expect(r.insights.get('amount')).toEqual(new Set(['sum']))
    expect(r.insights.get('*')).toEqual(new Set(['count']))
  })

  it('multiple aggregates with aliases', () => {
    const r = parseUrl('$select=sum(amount):total,avg(price):avgPrice,min(age)')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 'total' },
      { $fn: 'avg', $field: 'price', $as: 'avgPrice' },
      { $fn: 'min', $field: 'age', $as: 'min_age' },
    ])
  })

  it('aggregates force array form even with exclusion prefix', () => {
    const r = parseUrl('$select=sum(amount),-password')
    expect(Array.isArray(r.controls.$select)).toBe(true)
  })

  it('dot-notation field in aggregate', () => {
    const r = parseUrl('$select=sum(order.total)')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'order.total', $as: 'sum_order.total' },
    ])
  })

  it('full aggregation query with groupBy, sort, limit', () => {
    const r = parseUrl('$select=sum(amount):total,currency&$groupBy=currency&$sort=-total&$limit=10')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 'total' },
      'currency',
    ])
    expect(r.controls.$groupBy).toEqual(['currency'])
    expect(r.controls.$sort).toEqual({ total: -1 })
    expect(r.controls.$limit).toBe(10)
    expect(r.insights.get('amount')).toEqual(new Set(['sum', '$order']))
    expect(r.insights.get('currency')).toEqual(new Set(['$select', '$groupBy']))
    expect(r.insights.has('total')).toBe(false)
  })

  it('aggregates inside $with sub-query', () => {
    const r = parseUrl('$with=orders($select=sum(total):revenue&$groupBy=status)')
    const orders = r.controls.$with![0] as { name: string; controls: Record<string, unknown> }
    expect(orders.name).toBe('orders')
    expect(orders.controls.$select).toEqual([
      { $fn: 'sum', $field: 'total', $as: 'revenue' },
    ])
    expect(orders.controls.$groupBy).toEqual(['status'])
  })

  it('all five aggregate functions', () => {
    const r = parseUrl('$select=sum(a),count(b),avg(c),min(d),max(e)')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'a', $as: 'sum_a' },
      { $fn: 'count', $field: 'b', $as: 'count_b' },
      { $fn: 'avg', $field: 'c', $as: 'avg_c' },
      { $fn: 'min', $field: 'd', $as: 'min_d' },
      { $fn: 'max', $field: 'e', $as: 'max_e' },
    ])
  })

  it('countDistinct(field), with and without alias', () => {
    const r = parseUrl('$select=region,countDistinct(customerId),countDistinct(customerId):n&$groupBy=region')
    expect(r.controls.$select).toEqual([
      'region',
      { $fn: 'countDistinct', $field: 'customerId', $as: 'countDistinct_customerId' },
      { $fn: 'countDistinct', $field: 'customerId', $as: 'n' },
    ])
    expect(r.insights.get('customerId')).toEqual(new Set(['countDistinct']))
  })

  it('passes fn(*) through for any function — validation is core\'s (validateAggregateExpr)', () => {
    expect(parseUrl('$select=countDistinct(*),sum(*):s').controls.$select).toEqual([
      { $fn: 'countDistinct', $field: '*', $as: 'countDistinct_star' },
      { $fn: 'sum', $field: '*', $as: 's' },
    ])
  })

  it('custom (unknown) aggregate function', () => {
    const r = parseUrl('$select=stddev(score):sd')
    expect(r.controls.$select).toEqual([
      { $fn: 'stddev', $field: 'score', $as: 'sd' },
    ])
    expect(r.insights.get('score')).toEqual(new Set(['stddev']))
  })

  it('same field with multiple aggregates', () => {
    const r = parseUrl('$select=sum(amount):total,avg(amount):mean')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 'total' },
      { $fn: 'avg', $field: 'amount', $as: 'mean' },
    ])
    expect(r.insights.get('amount')).toEqual(new Set(['sum', 'avg']))
  })

  it('aggregate combined with filter', () => {
    const r = parseUrl('status=active&$select=count(*):n&$groupBy=category')
    expect(r.filter).toEqual({ status: 'active' })
    expect(r.controls.$select).toEqual([
      { $fn: 'count', $field: '*', $as: 'n' },
    ])
    expect(r.controls.$groupBy).toEqual(['category'])
  })

  it('plain word with parens that is not aggregate stays as string', () => {
    // A word like "name" without parens is a plain field
    const r = parseUrl('$select=name')
    expect(r.controls.$select).toEqual(['name'])
  })

  it('$groupBy with dot-notation fields', () => {
    const r = parseUrl('$groupBy=address.city,address.country')
    expect(r.controls.$groupBy).toEqual(['address.city', 'address.country'])
  })

  it('aggregate insights bubble up from nested $with', () => {
    const r = parseUrl('$with=orders($select=sum(amount):total&$groupBy=status)')
    expect(r.insights.get('orders')).toEqual(new Set(['$with']))
    expect(r.insights.get('orders.amount')).toEqual(new Set(['sum']))
    expect(r.insights.get('orders.status')).toEqual(new Set(['$groupBy']))
  })

  it('percent-encoded aggregate syntax', () => {
    // sum(amount):total percent-encoded
    const r = parseUrl('$select=sum%28amount%29%3Atotal')
    expect(r.controls.$select).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 'total' },
    ])
  })
})

describe('parseUrl – $having', () => {
  it('single condition', () => {
    const r = parseUrl('$having=total>1000')
    expect(r.controls.$having).toEqual({ total: { $gt: 1000 } })
    expect(r.insights.get('total')).toEqual(new Set(['$having']))
  })

  it('multiple $having params AND-merged', () => {
    const r = parseUrl('$having=total>1000&$having=count_star>=5')
    expect(r.controls.$having).toEqual({
      $and: [
        { total: { $gt: 1000 } },
        { count_star: { $gte: 5 } },
      ],
    })
    expect(r.insights.get('total')).toEqual(new Set(['$having']))
    expect(r.insights.get('count_star')).toEqual(new Set(['$having']))
  })

  it('parenthesized multi-condition', () => {
    const r = parseUrl('$having=(total>1000&count_star>=5)')
    expect(r.controls.$having).toEqual({
      total: { $gt: 1000 },
      count_star: { $gte: 5 },
    })
  })

  it('OR via ^', () => {
    const r = parseUrl('$having=total>1000^avg_price<50')
    expect(r.controls.$having).toEqual({
      $or: [
        { total: { $gt: 1000 } },
        { avg_price: { $lt: 50 } },
      ],
    })
  })

  it('NOT via !()', () => {
    const r = parseUrl('$having=!(total<100)')
    expect(r.controls.$having).toEqual({
      $not: { total: { $lt: 100 } },
    })
  })

  it('empty value is ignored', () => {
    const r = parseUrl('$having=')
    expect(r.controls.$having).toBeUndefined()
  })

  it('combined with full aggregation query', () => {
    const r = parseUrl('$select=sum(amount):total,currency&$groupBy=currency&$having=total>1000&$sort=-total')
    expect(r.controls.$having).toEqual({ total: { $gt: 1000 } })
    expect(r.controls.$groupBy).toEqual(['currency'])
    expect(r.controls.$sort).toEqual({ total: -1 })
    // `total` is the alias of sum(amount): $having and $sort resolve to the source field
    expect(r.insights.has('total')).toBe(false)
    expect(r.insights.get('amount')).toEqual(new Set(['sum', '$having', '$order']))
    expect(r.insights.get('currency')).toEqual(new Set(['$select', '$groupBy']))
  })

  it('$sort by aggregate alias resolves insight to real field', () => {
    const r = parseUrl('$select=category,sum(amount):total&$sort=total')
    expect(r.insights.get('amount')).toEqual(new Set(['sum', '$order']))
    expect(r.insights.has('total')).toBe(false)
  })

  it('$sort by aggregate alias (descending) resolves insight to real field', () => {
    const r = parseUrl('$select=sum(amount):total&$sort=-total')
    expect(r.insights.get('amount')).toEqual(new Set(['sum', '$order']))
    expect(r.insights.has('total')).toBe(false)
  })

  it('$sort by non-alias field keeps field name in insight', () => {
    const r = parseUrl('$select=sum(amount):total&$sort=-createdAt')
    expect(r.insights.get('createdAt')).toEqual(new Set(['$order']))
    expect(r.insights.get('amount')).toEqual(new Set(['sum']))
  })

  it('$having inside $with sub-query', () => {
    const r = parseUrl('$with=orders($select=sum(total):revenue&$groupBy=status&$having=revenue>500)')
    const orders = r.controls.$with![0] as { name: string; controls: Record<string, unknown> }
    expect(orders.controls.$having).toEqual({ revenue: { $gt: 500 } })
    // `revenue` is the alias of sum(total)
    expect(r.insights.has('orders.revenue')).toBe(false)
    expect(r.insights.get('orders.total')).toEqual(new Set(['sum', '$having']))
  })
})

// A `$with` body is itself a query string embedded in the outer one, so it is
// percent-decoded once per nesting level — clients that encode the whole
// `$with` value (URLSearchParams, encodeURIComponent) rely on this.
describe('parseUrl – $with body decoding', () => {
  type Rel = { name: string; filter: Record<string, unknown>; controls: Record<string, any> }
  const rels = (qs: string) => parseUrl(qs).controls.$with as Rel[]

  it('decodes a relation body once more than its `$with` segment', () => {
    expect(rels("$with=posts(t='%2541')")[0].filter).toEqual({ t: 'A' })
    expect(rels("$with=posts(t='%41')")[0].filter).toEqual({ t: 'A' })
  })

  it('parses a `$with` value encoded as a whole by URLSearchParams', () => {
    const qs = new URLSearchParams({
      $with: "posts(status=active&$limit=2&name='50%25'),author",
    }).toString()
    // the value's structure is fully percent-encoded
    expect(qs.slice('%24with='.length)).not.toMatch(/[(),&=$']/u)
    const [posts, author] = rels(qs)
    expect(posts).toMatchObject({
      name: 'posts',
      filter: { status: 'active', name: '50%' },
      controls: { $limit: 2 },
    })
    expect(author).toMatchObject({ name: 'author', filter: {}, controls: {} })
  })

  it('parses a `$with` value encoded by encodeURIComponent (raw parens)', () => {
    const [posts, author] = rels(
      '$with=' + encodeURIComponent('posts($sort=-d&$limit=5&x=1),author'),
    )
    expect(posts).toMatchObject({ filter: { x: 1 }, controls: { $sort: { d: -1 }, $limit: 5 } })
    expect(author.name).toBe('author')
  })

  it('parses mixed raw/encoded structure (`posts(a=1)%2Cauthor`)', () => {
    expect(rels('$with=posts(a=1)%2Cauthor').map((r) => [r.name, r.filter])).toEqual([
      ['posts', { a: 1 }],
      ['author', {}],
    ])
  })

  it('keeps a body segment that is not valid percent-encoding at its second decode', () => {
    // Hand-written with a single level of encoding: 0.1.8 threw "URI malformed".
    expect(rels("$with=posts(name='50%25')")[0].filter).toEqual({ name: '50%' })
    const posts = rels("$with=posts($with=c(name='50%25'&x=1))")[0]
    expect((posts.controls.$with[0] as Rel).filter).toEqual({ name: '50%', x: 1 })
  })

  it('still rejects malformed percent-encoding at the top level', () => {
    expect(() => parseUrl("name='50%'")).toThrow(URIError)
  })
})

describe('parseUrl – calendar buckets in $select', () => {
  const select = (qs: string) => parseUrl(qs).controls.$select

  it('parses every argument form (design §9.1 examples)', () => {
    expect(select('$select=bucket(openedAt,day)')).toEqual([
      { $bucket: 'day', $field: 'openedAt', $as: 'day_openedAt' },
    ])
    expect(select("$select=bucket(openedAt,day,'Europe/Berlin'):day")).toEqual([
      { $bucket: 'day', $field: 'openedAt', $tz: 'Europe/Berlin', $as: 'day' },
    ])
    expect(select("$select=bucket(openedAt,week,'America/New_York',sun):wk")).toEqual([
      { $bucket: 'week', $field: 'openedAt', $tz: 'America/New_York', $weekStart: 'sun', $as: 'wk' },
    ])
    expect(select('$select=bucket(openedAt,week,,sun)')).toEqual([
      { $bucket: 'week', $field: 'openedAt', $weekStart: 'sun', $as: 'week_openedAt' },
    ])
  })

  it('accepts a bare zone, and an empty trailing zone slot means the default', () => {
    expect(select('$select=bucket(t,day,Europe/Berlin)')).toEqual([
      { $bucket: 'day', $field: 't', $tz: 'Europe/Berlin', $as: 'day_t' },
    ])
    expect(select('$select=bucket(t,day,Etc/GMT+5):d')).toEqual([
      { $bucket: 'day', $field: 't', $tz: 'Etc/GMT+5', $as: 'd' },
    ])
    expect(select('$select=bucket(t,day,)')).toEqual([{ $bucket: 'day', $field: 't', $as: 'day_t' }])
  })

  it('is syntactic only: unknown unit, week start and zone pass through', () => {
    expect(select("$select=bucket(t,hour,'Mars/Olympus',funday):x")).toEqual([
      { $bucket: 'hour', $field: 't', $tz: 'Mars/Olympus', $weekStart: 'funday', $as: 'x' },
    ])
    // a quoted zone may hold any chars (the core rejects them): commas, parens, escaped quotes
    expect(select("$select=bucket(t,day,'a,b)\\'c'),n")).toEqual([
      { $bucket: 'day', $field: 't', $tz: "a,b)'c", $as: 'day_t' },
      'n',
    ])
    // a dotted source keeps the default alias; the core requires an explicit $as for it
    expect(select('$select=bucket(stats.firstSeenAt,day)')).toEqual([
      { $bucket: 'day', $field: 'stats.firstSeenAt', $as: 'day_stats.firstSeenAt' },
    ])
  })

  it('keeps entry order when mixed with plain fields and aggregates', () => {
    expect(select("$select=bucket(openedAt,week,'Europe/Berlin',sun):week,status,count(*):n")).toEqual([
      { $bucket: 'week', $field: 'openedAt', $tz: 'Europe/Berlin', $weekStart: 'sun', $as: 'week' },
      'status',
      { $fn: 'count', $field: '*', $as: 'n' },
    ])
  })

  it('forces the array form next to an exclusion, like aggregates', () => {
    expect(Array.isArray(select('$select=bucket(t,day),-secret'))).toBe(true)
  })

  it('parses a percent-encoded bucket', () => {
    expect(select('$select=bucket%28openedAt%2Cweek%2C%27Europe%2FBerlin%27%2Csun%29%3Aweek')).toEqual([
      { $bucket: 'week', $field: 'openedAt', $tz: 'Europe/Berlin', $weekStart: 'sun', $as: 'week' },
    ])
  })

  it('parses the design §0 query', () => {
    const r = parseUrl(
      'openedAt>=1772323200000&openedAt<1775001600000' +
        "&$select=bucket(openedAt,week,'Europe/Berlin',sun):week,status,count(*):n" +
        "&$groupBy=week,status&$having=(week>='2026-03-01'&n>0)&$sort=week,status&$limit=50",
    )
    expect(r.filter).toEqual({ openedAt: { $gte: 1772323200000, $lt: 1775001600000 } })
    expect(r.controls).toEqual({
      $select: [
        { $bucket: 'week', $field: 'openedAt', $tz: 'Europe/Berlin', $weekStart: 'sun', $as: 'week' },
        'status',
        { $fn: 'count', $field: '*', $as: 'n' },
      ],
      $groupBy: ['week', 'status'],
      $having: { week: { $gte: '2026-03-01' }, n: { $gt: 0 } },
      $sort: { week: 1, status: 1 },
      $limit: 50,
    })
  })

  it('parses an hour bucket and a $having on its YYYY-MM-DDTHH:00 label', () => {
    const r = parseUrl(
      "$select=bucket(openedAt,hour,'Asia/Kolkata'):h,count(*):n&$groupBy=h&$having=h>='2026-03-29T05:00'&$sort=h",
    )
    expect(r.controls).toEqual({
      $select: [
        { $bucket: 'hour', $field: 'openedAt', $tz: 'Asia/Kolkata', $as: 'h' },
        { $fn: 'count', $field: '*', $as: 'n' },
      ],
      $groupBy: ['h'],
      $having: { h: { $gte: '2026-03-29T05:00' } },
      $sort: { h: 1 },
    })
    expect(select('$select=bucket(openedAt,hour)')).toEqual([{ $bucket: 'hour', $field: 'openedAt', $as: 'hour_openedAt' }])
  })

  it('parses a bucket inside a $with relation', () => {
    const r = parseUrl('$with=orders($select=bucket(createdAt,month):m,sum(total):s&$groupBy=m)')
    const orders = r.controls.$with![0] as { name: string; controls: Record<string, unknown> }
    expect(orders.controls.$select).toEqual([
      { $bucket: 'month', $field: 'createdAt', $as: 'm' },
      { $fn: 'sum', $field: 'total', $as: 's' },
    ])
    expect(r.insights.get('orders.createdAt')).toEqual(new Set(['$bucket', '$groupBy']))
  })

  it('throws on malformed bucket syntax', () => {
    for (const item of [
      'bucket(',
      'bucket()',
      'bucket(a)',
      'bucket(,day)',
      'bucket(a,)',
      'bucket(a,day,UTC,sun,x)',
      'bucket(a,day,UTC,)',
      'bucket(a,day):',
      'bucket(a,day):a-b',
      'bucket(a,day):a:b',
      'bucket(a,day)x',
      'bucket(a,day,Europe Berlin)',
      "bucket(a,day,'unterminated)",
      'bucket(a(b),day)',
      "bucket(a,'day')",
      'bucket(a,day,UTC,s-n)',
    ]) {
      expect(() => parseUrl(`$select=${encodeURIComponent(item)}`), item).toThrow(SyntaxError)
    }
  })
})

describe('parseUrl – calendar bucket insights', () => {
  it('captures the source field with $bucket and resolves alias references', () => {
    const r = parseUrl(
      "$select=bucket(openedAt,week):wk,sum(amount):total&$groupBy=wk&$sort=-wk,total&$having=(wk>='2026-03-01'&total>5)",
    )
    expect(r.insights.get('openedAt')).toEqual(new Set(['$bucket', '$groupBy', '$order', '$having']))
    expect(r.insights.get('amount')).toEqual(new Set(['sum', '$order', '$having']))
    expect(r.insights.has('wk')).toBe(false)
    expect(r.insights.has('total')).toBe(false)
  })

  it('resolves alias references that come before $select', () => {
    const r = parseUrl('$groupBy=d&$sort=d&$select=bucket(t,day):d')
    expect(r.insights.get('t')).toEqual(new Set(['$bucket', '$groupBy', '$order']))
    expect(r.insights.has('d')).toBe(false)
  })

  it('matches core computeInsights for the same query', () => {
    // toEqual compares Maps and Sets regardless of insertion order
    for (const qs of [
      "status=open&$select=bucket(openedAt,week,'Europe/Berlin',sun):week,status,count(*):n" +
        "&$groupBy=week,status&$having=(week>='2026-03-01'&n>0)&$sort=-week",
      '$sort=-total&$select=-secret&a>1&$with=posts($select=sum(v):total&$groupBy=k&$sort=total&x=1),tags',
    ]) {
      const r = parseUrl(qs)
      expect(r.insights, qs).toEqual(computeInsights(r.filter, r.controls))
    }
  })
})

describe('parseUrl – relational predicates', () => {
  it('parses field=$some(<expr>) into a predicate on the nav field', () => {
    const r = parseUrl('ticket=$some(teamId{t1,t2}&status=open)')
    expect(r.filter).toEqual({ ticket: { $some: { teamId: { $in: ['t1', 't2'] }, status: 'open' } } })
  })

  it('parses $none and an empty body', () => {
    expect(parseUrl('ticket=$none()').filter).toEqual({ ticket: { $none: {} } })
    expect(parseUrl('ticket=$some()').filter).toEqual({ ticket: { $some: {} } })
  })

  it('records insights with the nav prefix, nested', () => {
    const r = parseUrl('ticket=$some(status=open&team=$none(name=x))&title=a')
    expect(r.insights.get('ticket')).toEqual(new Set(['$some']))
    expect(r.insights.get('ticket.status')).toEqual(new Set(['$eq']))
    expect(r.insights.get('ticket.team')).toEqual(new Set(['$none']))
    expect(r.insights.get('ticket.team.name')).toEqual(new Set(['$eq']))
    expect(r.insights.get('title')).toEqual(new Set(['$eq']))
    expect(r.insights.has('status')).toBe(false)
    // eager insights match the lazy ones
    expect(r.insights).toEqual(computeInsights(r.filter, r.controls))
  })

  it('keeps OR inside the body and combines with outer OR / NOT', () => {
    expect(parseUrl('ticket=$some(status=open^status=new)').filter).toEqual({
      ticket: { $some: { $or: [{ status: 'open' }, { status: 'new' }] } },
    })
    expect(parseUrl('a=1^!(ticket=$some(status=open))').filter).toEqual({
      $or: [{ a: 1 }, { $not: { ticket: { $some: { status: 'open' } } } }],
    })
  })

  it('ANDs $some and $none on one key into one operator map; repeats stay separate', () => {
    expect(parseUrl('ticket=$some(a=1)&ticket=$none(b=2)').filter).toEqual({
      ticket: { $some: { a: 1 }, $none: { b: 2 } },
    })
    expect(parseUrl('ticket=$some(a=1)&ticket=$some(b=2)').filter).toEqual({
      $and: [{ ticket: { $some: { a: 1 } } }, { ticket: { $some: { b: 2 } } }],
    })
    // a predicate never merges with a comparison on the same key
    expect(parseUrl('ticket=$some(a=1)&ticket=5').filter).toEqual({
      $and: [{ ticket: { $some: { a: 1 } } }, { ticket: 5 }],
    })
    expect(parseUrl('ticket!=5&ticket=$none()').filter).toEqual({
      $and: [{ ticket: { $ne: 5 } }, { ticket: { $none: {} } }],
    })
  })

  it('accepts predicates inside a $with body', () => {
    const r = parseUrl('$with=a(b=$some(c=1))')
    const rel = r.controls.$with![0] as { name: string; filter: unknown }
    expect(rel.name).toBe('a')
    expect(rel.filter).toEqual({ b: { $some: { c: 1 } } })
  })

  it('a quoted value with a paren inside the body', () => {
    expect(parseUrl("ticket=$some(title='a%29b')").filter).toEqual({ ticket: { $some: { title: 'a)b' } } })
  })

  it('rejects malformed predicates', () => {
    expect(() => parseUrl('ticket=$some')).toThrow(SyntaxError)
    expect(() => parseUrl('ticket=$some(status=open')).toThrow()
    expect(() => parseUrl('ticket!=$some(status=open)')).toThrow(/must follow "="/)
    expect(() => parseUrl('ticket>$none()')).toThrow(/must follow "="/)
    expect(() => parseUrl('ticket=$every(status=open)')).toThrow()
  })

  it('an unterminated body is a SyntaxError, never a TypeError', () => {
    for (const q of ['ticket=$some(', 'ticket=$none(', 'ticket=$some(team=$some(', 'a=1&ticket=$some(', '(', '!(']) {
      expect(() => parseUrl(q), q).toThrow(SyntaxError)
    }
  })

  it('caps relational predicate nesting (MAX_RELATION_DEPTH)', () => {
    const nest = (n: number) => 'a=$some('.repeat(n) + ')'.repeat(n)
    expect(() => parseUrl(nest(32))).not.toThrow()
    expect(() => parseUrl(nest(33))).toThrow(/nested deeper than 32/)
    expect(() => parseUrl(nest(2000))).toThrow(SyntaxError)
  })
})

describe('parseUrl – $with body', () => {
  it('a body without its closing paren, or with text after it, is a SyntaxError', () => {
    for (const qs of ['$with=posts(', '$with=posts(status=active', '$with=posts($limit=5&$with=tags(a=1)', '$with=posts(a=1)x']) {
      expect(() => parseUrl(qs), qs).toThrow(/Malformed \$with relation "posts/)
    }
    expect(() => parseUrl("$with=posts(a='(')")).not.toThrow()
    expect(parseUrl('$with=posts()').controls.$with).toEqual([{ name: 'posts', filter: {}, controls: {} }])
  })
})

describe('parseUrl – group nesting cap', () => {
  it('caps nested groups with a SyntaxError', () => {
    for (const open of ['(', '!(']) {
      const nest = (n: number) => open.repeat(n) + 'a=1' + ')'.repeat(n)
      expect(() => parseUrl(nest(100))).not.toThrow()
      expect(() => parseUrl(nest(101))).toThrow(/nested deeper than 100/)
      expect(() => parseUrl(nest(5000))).toThrow(SyntaxError)
    }
  })

  it('counts nesting, not groups', () => {
    const many = Array.from({ length: 300 }, (_, i) => `(a=${i})`).join('^')
    expect((parseUrl(many).filter as { $or: unknown[] }).$or).toHaveLength(300)
  })
})

describe('parseUrl – a comma in an unquoted value', () => {
  it('ends the value, so a value with a comma must be quoted', () => {
    expect(parseUrl('city{Paris,New York,Rome}').filter).toEqual({ city: { $in: ['Paris', 'New York', 'Rome'] } })
    expect(parseUrl('city!{Paris,New York}').filter).toEqual({ city: { $nin: ['Paris', 'New York'] } })
    expect(() => parseUrl('title=Hello, world')).toThrow(SyntaxError)
    expect(() => parseUrl('title=Hello,world')).toThrow(SyntaxError)
    expect(parseUrl("title='Hello, world'").filter).toEqual({ title: 'Hello, world' })
  })
})

describe('parseUrl – empty IN / NOT IN lists', () => {
  it('parses code{} as an empty $in and code!{} as an empty $nin', () => {
    expect(parseUrl('code{}').filter).toEqual({ code: { $in: [] } })
    expect(parseUrl('code!{}').filter).toEqual({ code: { $nin: [] } })
  })

  it('ignores whitespace inside the braces', () => {
    expect(parseUrl('code{ }').filter).toEqual({ code: { $in: [] } })
    expect(parseUrl('code!{  }').filter).toEqual({ code: { $nin: [] } })
  })

  it('works inside groups, negation and combinations', () => {
    expect(parseUrl('!(code{})').filter).toEqual({ $not: { code: { $in: [] } } })
    expect(parseUrl('(code{})^x=1').filter).toEqual({ $or: [{ code: { $in: [] } }, { x: 1 }] })
    expect(parseUrl('code{}^x=1').filter).toEqual({ $or: [{ code: { $in: [] } }, { x: 1 }] })
    expect(parseUrl('code{}&x=1').filter).toEqual({ code: { $in: [] }, x: 1 })
  })

  it('keeps same-field clauses separate (never widens)', () => {
    expect(parseUrl('code{}&code{a}').filter).toEqual({
      $and: [{ code: { $in: [] } }, { code: { $in: ['a'] } }],
    })
  })

  it('parses a relational predicate over an empty list', () => {
    expect(parseUrl('rel=$some(code{})').filter).toEqual({ rel: { $some: { code: { $in: [] } } } })
  })

  it('records the field in the insights', () => {
    expect(parseUrl('code{}').insights.get('code')).toEqual(new Set(['$in']))
    expect(parseUrl('code!{}').insights.get('code')).toEqual(new Set(['$nin']))
  })

  it('still rejects malformed lists', () => {
    for (const bad of ['code{,}', 'code{a,}', 'code{,a}', 'code{', 'code!{', 'code{a', 'code{}}']) {
      expect(() => parseUrl(bad), bad).toThrow()
    }
  })

  it('non-empty lists are unchanged', () => {
    expect(parseUrl('code{a,b}').filter).toEqual({ code: { $in: ['a', 'b'] } })
  })
})

describe('parseUrl – arithmetic $select items', () => {
  const sel = (qs: string) => parseUrl(qs).controls.$select

  it('parses expr(<arith>):alias as a group-level expression', () => {
    expect(sel('$select=expr(est/open):avgEst')).toEqual([
      { $expr: { $op: '/', $args: ['est', 'open'] }, $as: 'avgEst' },
    ])
  })

  it('parses fn(<arith>):alias as an expression aggregate', () => {
    expect(sel('$select=sum(price*qty):rev')).toEqual([
      { $fn: 'sum', $expr: { $op: '*', $args: ['price', 'qty'] }, $as: 'rev' },
    ])
    for (const fn of ['avg', 'min', 'max']) {
      expect(sel(`$select=${fn}(a-b):x`)).toEqual([{ $fn: fn, $expr: { $op: '-', $args: ['a', 'b'] }, $as: 'x' }])
    }
  })

  it('keeps simple field aggregates unchanged, including first / last', () => {
    expect(sel('$select=sum(price):total,first(raisedAt),last(raisedAt):newest')).toEqual([
      { $fn: 'sum', $field: 'price', $as: 'total' },
      { $fn: 'first', $field: 'raisedAt', $as: 'first_raisedAt' },
      { $fn: 'last', $field: 'raisedAt', $as: 'newest' },
    ])
  })

  it('reads %2B (decoded by the segment) and a raw + as plus', () => {
    const want = [{ $expr: { $op: '+', $args: [{ $op: '*', $args: ['open', 10] }, 'sevMax'] }, $as: 'rank' }]
    expect(sel('$select=expr(open*10%2BsevMax):rank')).toEqual(want)
    expect(sel('$select=expr(open*10+sevMax):rank')).toEqual(want)
    expect(sel('$select=expr(open%20%2B%201):x')).toEqual([{ $expr: { $op: '+', $args: ['open', 1] }, $as: 'x' }])
  })

  it('rejects a + decoded to a space (missing operator)', () => {
    expect(() => parseUrl('$select=expr(open 1):x')).toThrow(/Missing operator/)
  })

  it('keeps nested parentheses and coalesce commas whole', () => {
    expect(sel('$select=a,expr(coalesce(b,0)*(c-d)):x,count(*):n')).toEqual([
      'a',
      {
        $expr: {
          $op: '*',
          $args: [{ $op: 'coalesce', $args: ['b', 0] }, { $op: '-', $args: ['c', 'd'] }],
        },
        $as: 'x',
      },
      { $fn: 'count', $field: '*', $as: 'n' },
    ])
  })

  it('parses negative literals and unary minus', () => {
    expect(sel('$select=expr(-a*-2):x')).toEqual([
      { $expr: { $op: '*', $args: [{ $op: '-', $args: ['a'] }, -2] }, $as: 'x' },
    ])
  })

  it('requires an alias', () => {
    expect(() => parseUrl('$select=expr(a/b)')).toThrow(/Malformed \$select item "expr\(a\/b\)": expected :alias/)
    expect(() => parseUrl('$select=sum(a*b)')).toThrow(/expected :alias/)
  })

  it('throws on malformed items instead of dropping them', () => {
    for (const bad of [
      'sum(a',
      'expr(a/',
      'expr(a/b',
      'sum()',
      'sum(a,b)',
      'sum(a*b):',
      'expr(1 2):x',
      'expr(a$b):x',
      'expr(foo(a)):x',
      'sum(a)x',
      'sum(a):b c',
    ]) {
      expect(() => parseUrl(`$select=${bad}`), bad).toThrow(SyntaxError)
    }
    expect(() => parseUrl('$select=sum()')).toThrow(/Malformed \$select item "sum\(\)"/)
  })

  it('rejects an unknown function over an expression at the URL level', () => {
    expect(() => parseUrl('$select=foo(a*b):x')).toThrow(/Malformed \$select item "foo\(a\*b\):x": unknown function "foo"/)
    expect(() => parseUrl('$select=count(a*b):x')).toThrow(/unknown function "count"/)
  })

  it('preserves entry order next to fields, aggregates and buckets', () => {
    expect(sel('$select=g,bucket(at,day):d,sum(a*b):s,expr(s/2):h,max(c)')).toEqual([
      'g',
      { $bucket: 'day', $field: 'at', $as: 'd' },
      { $fn: 'sum', $expr: { $op: '*', $args: ['a', 'b'] }, $as: 's' },
      { $expr: { $op: '/', $args: ['s', 2] }, $as: 'h' },
      { $fn: 'max', $field: 'c', $as: 'max_c' },
    ])
  })

  it('captures insights for operands and row-order keys', () => {
    const q = parseUrl('$groupBy=g&$select=g,sum(price*qty):rev,expr(rev/2):half,first(title):t&$rowOrder=at&$sort=-half')
    expect(q.insights.get('price')).toEqual(new Set(['sum']))
    expect(q.insights.get('qty')).toEqual(new Set(['sum']))
    expect(q.insights.get('title')).toEqual(new Set(['first']))
    expect(q.insights.get('at')).toEqual(new Set(['$order']))
    expect(q.insights.has('rev')).toBe(false)
    expect(q.insights.has('half')).toBe(false)
  })
})

describe('parseUrl – $rowOrder', () => {
  it('parses like $sort', () => {
    expect(parseUrl('$rowOrder=raisedAt,-id').controls.$rowOrder).toEqual({ raisedAt: 1, id: -1 })
  })

  it('does not leak into $sort', () => {
    const c = parseUrl('$rowOrder=a&$sort=-b').controls
    expect(c.$rowOrder).toEqual({ a: 1 })
    expect(c.$sort).toEqual({ b: -1 })
  })
})

describe('parseUrl – null placement suffix', () => {
  it('reads :first / :last on $sort keys into $nulls', () => {
    const c = parseUrl('$sort=-amount:last,name:first,id').controls
    expect(c.$sort).toEqual({ amount: -1, name: 1, id: 1 })
    expect(c.$nulls).toEqual({ amount: 'last', name: 'first' })
  })

  it('adds no $nulls without a suffix', () => {
    expect(parseUrl('$sort=-amount,name').controls).toEqual({ $sort: { amount: -1, name: 1 } })
  })

  it('accepts the suffix through the $order alias and on $rowOrder', () => {
    expect(parseUrl('$order=-amount:last').controls).toEqual({ $sort: { amount: -1 }, $nulls: { amount: 'last' } })
    expect(parseUrl('$rowOrder=raisedAt:first,-id').controls).toEqual({
      $rowOrder: { raisedAt: 1, id: -1 },
      $nulls: { raisedAt: 'first' },
    })
  })

  it('shares one $nulls between $sort and $rowOrder', () => {
    expect(parseUrl('$sort=-total:last&$rowOrder=at:first').controls.$nulls).toEqual({ total: 'last', at: 'first' })
    // The same placement on both is not a conflict
    expect(parseUrl('$sort=a:last&$rowOrder=-a:last').controls.$nulls).toEqual({ a: 'last' })
  })

  it('keeps the placement when a later key names none', () => {
    const c = parseUrl('$sort=a:first&$sort=-a').controls
    expect(c.$sort).toEqual({ a: -1 })
    expect(c.$nulls).toEqual({ a: 'first' })
  })

  it('handles dotted paths and splits on the last ":"', () => {
    expect(parseUrl('$sort=-author.name:last').controls).toEqual({
      $sort: { 'author.name': -1 },
      $nulls: { 'author.name': 'last' },
    })
    expect(parseUrl('$sort=a:b:first').controls).toEqual({ $sort: { 'a:b': 1 }, $nulls: { 'a:b': 'first' } })
  })

  it('reads a percent-encoded ":" as the suffix separator', () => {
    expect(parseUrl('$sort=-amount%3Alast').controls).toEqual({ $sort: { amount: -1 }, $nulls: { amount: 'last' } })
    expect(() => parseUrl('$sort=a%3Alast%20')).toThrow(SyntaxError)
  })

  it('works inside a $with relation', () => {
    const rel = parseUrl('$with=posts($sort=-date:last&$limit=5)').controls.$with![0] as { controls: unknown }
    expect(rel.controls).toEqual({ $sort: { date: -1 }, $nulls: { date: 'last' }, $limit: 5 })
    const encoded = parseUrl('$with=posts($sort=-date%253Alast,id:first)').controls.$with![0] as { controls: unknown }
    expect(encoded.controls).toEqual({ $sort: { date: -1, id: 1 }, $nulls: { date: 'last', id: 'first' } })
  })

  it('reports sorted fields in insights as before', () => {
    expect(parseUrl('$sort=-amount:last').insights).toEqual(new Map([['amount', new Set(['$order'])]]))
  })

  it('rejects an unknown or empty placement', () => {
    expect(() => parseUrl('$sort=a:middle')).toThrow('Malformed $sort item "a:middle": null placement must be "first" or "last"')
    expect(() => parseUrl('$sort=a:')).toThrow('Malformed $sort item "a:": null placement must be "first" or "last"')
    expect(() => parseUrl('$sort=a:LAST')).toThrow(SyntaxError)
    expect(() => parseUrl('$order=a:x')).toThrow('Malformed $order item "a:x"')
    expect(() => parseUrl('$rowOrder=a:x')).toThrow('Malformed $rowOrder item "a:x"')
    // A colon in a field name is only readable with a placement after it
    expect(() => parseUrl('$sort=a:b')).toThrow(SyntaxError)
  })

  it('rejects a placement without a field', () => {
    expect(() => parseUrl('$sort=:first')).toThrow('Malformed $sort item ":first": missing field')
    expect(() => parseUrl('$sort=-:last')).toThrow('Malformed $sort item "-:last": missing field')
  })

  it('rejects conflicting placements for one field', () => {
    expect(() => parseUrl('$sort=a:first,a:last')).toThrow('Conflicting null placement for "a": "first" and "last"')
    expect(() => parseUrl('$sort=a:first&$rowOrder=a:last')).toThrow('Conflicting null placement for "a"')
  })

  it('rejects $nulls as a URL control', () => {
    expect(() => parseUrl('$nulls=a:first')).toThrow('$nulls is not a URL control')
    expect(() => parseUrl('$with=posts($nulls=a)')).toThrow(SyntaxError)
  })
})

describe('parseUrl – countDistinct over several fields', () => {
  it('countDistinct(a,b) → a field list, default alias joined with _', () => {
    const r = parseUrl('$select=region,countDistinct(customerId,day),countDistinct(a.b,c):pairs&$groupBy=region')
    expect(r.controls.$select).toEqual([
      'region',
      { $fn: 'countDistinct', $field: ['customerId', 'day'], $as: 'countDistinct_customerId_day' },
      { $fn: 'countDistinct', $field: ['a.b', 'c'], $as: 'pairs' },
    ])
    expect(r.insights.get('customerId')).toEqual(new Set(['countDistinct']))
    expect(r.insights.get('day')).toEqual(new Set(['countDistinct']))
    expect(r.insights.get('a.b')).toEqual(new Set(['countDistinct']))
  })

  it('a one-field list stays a string', () => {
    expect(parseUrl('$select=countDistinct(a)').controls.$select).toEqual([
      { $fn: 'countDistinct', $field: 'a', $as: 'countDistinct_a' },
    ])
  })

  it('only countDistinct takes several fields', () => {
    for (const bad of ['sum(a,b)', 'count(a,b):n', 'stddev(a,b):s', 'min(a,b)']) {
      expect(() => parseUrl(`$select=${bad}`), bad).toThrow(/only countDistinct takes several fields/)
    }
  })

  it('passes * inside a list through for core to reject (like fn(*))', () => {
    expect(parseUrl('$select=countDistinct(a,*):n').controls.$select).toEqual([
      { $fn: 'countDistinct', $field: ['a', '*'], $as: 'n' },
    ])
  })

  it('rejects an invalid alias after a field list', () => {
    expect(() => parseUrl('$select=countDistinct(a,b)x')).toThrow(/Malformed \$select item "countDistinct\(a,b\)x": invalid alias/)
  })
})

describe('parseUrl – conditional aggregates (`fn(field|<filter>):alias`)', () => {
  const sel = (qs: string) => parseUrl(qs).controls.$select

  it('count(*|status=ESTIMATED):estimated', () => {
    const r = parseUrl('$select=projectId,count(*|status=ESTIMATED):estimated&$groupBy=projectId')
    expect(r.controls.$select).toEqual([
      'projectId',
      { $fn: 'count', $field: '*', $as: 'estimated', $where: { status: 'ESTIMATED' } },
    ])
    // $where fields are reported as filter usage
    expect(r.insights.get('status')).toEqual(new Set(['$eq']))
  })

  it('every aggregate kind takes a condition: field, field list, expression', () => {
    expect(
      sel("$select=sum(amount|status{paid,refunded}&amount>0):s,countDistinct(a,b|x!=null):n,avg(price*qty|$exists=paidAt):r,first(title|title~=/^A/i):f"),
    ).toEqual([
      { $fn: 'sum', $field: 'amount', $as: 's', $where: { status: { $in: ['paid', 'refunded'] }, amount: { $gt: 0 } } },
      { $fn: 'countDistinct', $field: ['a', 'b'], $as: 'n', $where: { x: { $ne: null } } },
      { $fn: 'avg', $expr: { $op: '*', $args: ['price', 'qty'] }, $as: 'r', $where: { paidAt: { $exists: true } } },
      { $fn: 'first', $field: 'title', $as: 'f', $where: { title: { $regex: '/^A/i' } } },
    ])
  })

  it('the condition takes the full filter grammar: OR, NOT, nested parentheses', () => {
    expect(sel('$select=count(*|(a=1^b=2)&!(c=3^(d=4&e=5))):n')).toEqual([
      {
        $fn: 'count',
        $field: '*',
        $as: 'n',
        $where: {
          $and: [{ $or: [{ a: 1 }, { b: 2 }] }, { $not: { $or: [{ c: 3 }, { d: 4, e: 5 }] } }],
        },
      },
    ])
  })

  it('escaped characters: quotes, a | and parentheses inside quoted values, percent-encoding', () => {
    expect(sel("$select=count(*|name='it\\'s a|b (x)'):n,count(*|code='50%25'):m")).toEqual([
      { $fn: 'count', $field: '*', $as: 'n', $where: { name: "it's a|b (x)" } },
      { $fn: 'count', $field: '*', $as: 'm', $where: { code: '50%' } },
    ])
    // the whole item percent-encoded
    expect(sel('$select=' + encodeURIComponent("count(*|s='a&b'):n"))).toEqual([
      { $fn: 'count', $field: '*', $as: 'n', $where: { s: 'a&b' } },
    ])
  })

  it('an & inside the condition does not split the query', () => {
    const r = parseUrl('$select=count(*|a=1&b=2):n&c=3')
    expect(r.controls.$select).toEqual([{ $fn: 'count', $field: '*', $as: 'n', $where: { a: 1, b: 2 } }])
    expect(r.filter).toEqual({ c: 3 })
  })

  it('a condition needs an alias, a non-empty filter, and an aggregate', () => {
    expect(() => parseUrl('$select=count(*|a=1)')).toThrow(/a conditional aggregate needs an :alias/)
    expect(() => parseUrl('$select=count(*|):n')).toThrow(/empty condition after "\|"/)
    expect(() => parseUrl('$select=count(*|a=):n')).toThrow(/Malformed \$select item "count\(\*\|a=\):n": condition: /)
    expect(() => parseUrl('$select=expr(a/b|x=1):r')).toThrow(/a condition applies to aggregates only/)
  })
})

describe('parseUrl – two-level aggregates ($from)', () => {
  it('parses the inner level into controls.$from', () => {
    const r = parseUrl(
      'projectId=7&$from=($groupBy=userId,day&$select=bucket(createdAt,day):day,count(*):n&$having=n>0)&$groupBy=userId&$select=userId,avg(n):avgDaily&$sort=-avgDaily&$limit=5',
    )
    expect(r.filter).toEqual({ projectId: 7 })
    expect(r.controls.$from).toEqual({
      $groupBy: ['userId', 'day'],
      $select: [
        { $bucket: 'day', $field: 'createdAt', $as: 'day' },
        { $fn: 'count', $field: '*', $as: 'n' },
      ],
      $having: { n: { $gt: 0 } },
    })
    expect(r.controls.$groupBy).toEqual(['userId'])
    expect(r.controls.$select).toEqual(['userId', { $fn: 'avg', $field: 'n', $as: 'avgDaily' }])
    expect(r.controls.$sort).toEqual({ avgDaily: -1 })
    expect(r.controls.$limit).toBe(5)
  })

  it('reports the filter, the inner level, and root names that are not aliases (fail closed)', () => {
    const r = parseUrl('projectId=7&$from=($groupBy=userId&$select=count(*|status=open):open)&$select=avg(open):a,count(*|secret>1):s&$sort=-a,cost')
    expect([...r.insights.keys()].sort()).toEqual(['*', 'cost', 'projectId', 'secret', 'status', 'userId'])
    expect(r.insights.get('secret')).toEqual(new Set(['$gt']))
    expect(r.insights.get('cost')).toEqual(new Set(['$order']))
  })

  it('rejects $from inside a $with relation body', () => {
    for (const qs of ['$with=rel($from=($groupBy=secret))', '$with=a($with=b($from=($groupBy=x)))']) {
      expect(() => parseUrl(qs), qs).toThrow('$from is only valid at the top level of a query, not inside a $with relation')
    }
  })

  it('$rowOrder with :first / :last inside $from', () => {
    const r = parseUrl('$from=($groupBy=userId&$select=first(title):t&$rowOrder=-createdAt:last,id)&$select=count(*):n')
    expect(r.controls.$from).toEqual({
      $groupBy: ['userId'],
      $select: [{ $fn: 'first', $field: 'title', $as: 't' }],
      $rowOrder: { createdAt: -1, id: 1 },
      $nulls: { createdAt: 'last' },
    })
    expect(r.controls.$nulls).toBeUndefined()
  })

  it('a grouped $having with & inside $from', () => {
    const r = parseUrl('$from=($groupBy=g&$select=count(*):n&$having=(n>1&n<9))&$select=count(*):groups')
    expect((r.controls.$from as Record<string, unknown>).$having).toEqual({ n: { $gt: 1, $lt: 9 } })
  })

  it('field lists and conditions inside $from', () => {
    const r = parseUrl("$from=($groupBy=u&$select=countDistinct(a,b):p,count(*|s='x%2529'&t{1,2}):c)&$select=sum(c|p>1):total")
    expect(r.controls.$from).toEqual({
      $groupBy: ['u'],
      $select: [
        { $fn: 'countDistinct', $field: ['a', 'b'], $as: 'p' },
        { $fn: 'count', $field: '*', $as: 'c', $where: { s: 'x)', t: { $in: [1, 2] } } },
      ],
    })
    expect(r.controls.$select).toEqual([{ $fn: 'sum', $field: 'c', $as: 'total', $where: { p: { $gt: 1 } } }])
  })

  it('decodes the body once more than its segment, like a $with body', () => {
    expect(parseUrl("$from=($groupBy=g&$select=count(*|s='%2541'):n)").controls.$from).toEqual({
      $groupBy: ['g'],
      $select: [{ $fn: 'count', $field: '*', $as: 'n', $where: { s: 'A' } }],
    })
    // the whole value encoded by URLSearchParams
    const qs = new URLSearchParams({ $from: "($groupBy=g&$select=count(*|s='50%25'):n)" }).toString()
    expect(parseUrl(qs).controls.$from).toEqual({
      $groupBy: ['g'],
      $select: [{ $fn: 'count', $field: '*', $as: 'n', $where: { s: '50%' } }],
    })
  })

  it('rejects filter terms inside $from', () => {
    expect(() => parseUrl('$from=($groupBy=g&status=open)')).toThrow(
      'Filter terms are not allowed inside $from ("status=open") — put the filter on the query itself; it applies to the rows $from groups',
    )
    expect(() => parseUrl('$from=($groupBy=g&$exists=x)')).toThrow(/Filter terms are not allowed inside \$from/)
    expect(() => parseUrl('$from=((a=1^b=2)&$groupBy=g)')).toThrow(/Filter terms are not allowed inside \$from/)
  })

  it('rejects a second $from, a $from inside $from and other controls inside', () => {
    expect(() => parseUrl('$from=($groupBy=a)&$from=($groupBy=b)')).toThrow(
      'Duplicate $from: a two-level aggregate has one inner level',
    )
    expect(() => parseUrl('$from=($groupBy=a&$from=($groupBy=b))')).toThrow(
      'A $from cannot have its own $from — a query has two levels at most',
    )
    for (const ctl of ['$sort=a', '$limit=1', '$skip=1', '$count', '$with=rel', '$search=x']) {
      expect(() => parseUrl(`$from=($groupBy=a&${ctl})`), ctl).toThrow(
        /is not allowed inside \$from — use \$groupBy, \$select, \$rowOrder, \$having or \$nulls$/,
      )
    }
    expect(() => parseUrl('$from=($groupBy=a&$nulls=x)')).toThrow(/\$nulls is not a URL control/)
  })

  it('rejects a body without parentheses or with text after them', () => {
    for (const bad of ['$from=$groupBy=a', '$from=($groupBy=a', '$from=($groupBy=a)x', '$from=']) {
      expect(() => parseUrl(bad), bad).toThrow(/Malformed \$from: expected \$from=\( \$groupBy=…&\$select=… \)/)
    }
  })

  it('an empty body is an empty inner level (validation reports it)', () => {
    expect(parseUrl('$from=()&$select=count(*):n').controls.$from).toEqual({})
  })
})

describe('parseUrl – review follow-ups', () => {
  it('raw parentheses and & inside a quoted condition value do not unbalance the query', () => {
    const r = parseUrl("$select=count(*|name=')'):n,count(*|name='(a&b'):m&$groupBy=g&x=1")
    expect(r.controls.$select).toEqual([
      { $fn: 'count', $field: '*', $as: 'n', $where: { name: ')' } },
      { $fn: 'count', $field: '*', $as: 'm', $where: { name: '(a&b' } },
    ])
    expect(r.controls.$groupBy).toEqual(['g'])
    expect(r.filter).toEqual({ x: 1 })
    const f = parseUrl("$from=($groupBy=g&$select=count(*|s='a)'):c)&$select=sum(c):t")
    expect(f.controls.$from).toEqual({ $groupBy: ['g'], $select: [{ $fn: 'count', $field: '*', $as: 'c', $where: { s: 'a)' } }] })
    expect(parseUrl("(name='x)'^a=1)&b=2").filter).toEqual({ $and: [{ $or: [{ name: 'x)' }, { a: 1 }] }, { b: 2 }] })
    // a body is inside parentheses as a whole: a quoted $having value there may hold raw parens too
    expect(parseUrl("$from=($groupBy=a&$having=n=')'&$select=count(*):n)&$select=sum(n):t").controls.$from).toEqual({
      $groupBy: ['a'],
      $having: { n: ')' },
      $select: [{ $fn: 'count', $field: '*', $as: 'n' }],
    })
    expect((parseUrl("$with=posts(name='a)'&$limit=2)").controls.$with as { filter: unknown }[])[0].filter).toEqual({ name: 'a)' })
  })

  it('a quote at the top level stays an ordinary character (bare control values)', () => {
    const r = parseUrl("$search=it's&$limit=5&$with=posts($search=o'neil)")
    expect(r.controls.$search).toBe("it's")
    expect(r.controls.$limit).toBe(5)
    expect((r.controls.$with as { controls: Record<string, unknown> }[])[0].controls.$search).toBe("o'neil")
  })

  it('an apostrophe inside a word never pairs with a later quote', () => {
    type Rel = { filter: unknown; controls: Record<string, unknown> }
    const a = parseUrl("$with=posts($search=it's)&status='y'")
    expect(a.filter).toEqual({ status: 'y' })
    expect((a.controls.$with as Rel[])[0].controls.$search).toBe("it's")
    const b = parseUrl("$with=posts($search=it's&status='x')")
    expect((b.controls.$with as Rel[])[0]).toMatchObject({ filter: { status: 'x' }, controls: { $search: "it's" } })
    const c = parseUrl("$search=o'neil&name='a)'&x=1")
    expect(c.controls.$search).toBe("o'neil")
    expect(c.filter).toEqual({ name: 'a)', x: 1 })
    const d = parseUrl("$from=($groupBy=g&$select=count(*|s='x'):n)&$search=it's&$select=sum(n):t")
    expect(d.controls.$search).toBe("it's")
    expect(d.controls.$select).toEqual([{ $fn: 'sum', $field: 'n', $as: 't' }])
  })

  it('a quoted value with raw parentheses works at the top level too ($having=n=\')\')', () => {
    const r = parseUrl("$groupBy=a&$having=n=')'&$select=count(*):n")
    expect(r.controls.$having).toEqual({ n: ')' })
    expect(r.controls.$select).toEqual([{ $fn: 'count', $field: '*', $as: 'n' }])
    expect(parseUrl("name='(a&b'&x=1").filter).toEqual({ name: '(a&b', x: 1 })
  })

  it('a quote opened by a percent-encoded operator (encodeURIComponent leaves the quote raw)', () => {
    const r = parseUrl('$with=' + encodeURIComponent("posts(name='a)')") + '&x=1')
    expect((r.controls.$with as { filter: unknown }[])[0].filter).toEqual({ name: 'a)' })
    expect(r.filter).toEqual({ x: 1 })
  })

  it('a percent-encoded backslash escapes inside a quoted value, as the parser reads it', () => {
    for (const bs of ['%5C', '%5c']) {
      const raw = `name='a${bs}'&$limit=5&y='&x=1`
      expect(splitUrlSegments(raw), bs).toEqual([`name='a${bs}'&$limit=5&y='`, 'x=1'])
      const r = parseUrl(raw)
      expect(r.controls.$limit, bs).toBeUndefined()
      expect(r.filter, bs).toEqual({ name: "a'&$limit=5&y=", x: 1 })
    }
    // an escaped backslash before the closing quote: the quote closes
    expect(parseUrl("name='a%5C%5C'&$limit=5").filter).toEqual({ name: 'a\\' })
    expect(parseUrl("name='a%5C%5C'&$limit=5").controls.$limit).toBe(5)
  })

  describe('a quote after whitespace opens a quoted value, whichever whitespace it is', () => {
    // every character the lexer skips as whitespace, ASCII and not
    const whitespace = [' ', '\t', '\n', '\v', '\f', '\r', ' ', ' ', '　', '﻿']
    const label = (ws: string) => `U+${ws.charCodeAt(0).toString(16).padStart(4, '0')}`

    it('raw or percent-encoded, at the top level', () => {
      for (const ws of whitespace) {
        for (const sep of [ws, encodeURIComponent(ws)]) {
          const raw = `name=${sep}'a&b)'&x=1`
          expect(splitUrlSegments(raw), `${label(ws)} as ${JSON.stringify(sep)}`).toEqual([`name=${sep}'a&b)'`, 'x=1'])
          expect(parseUrl(raw).filter, `${label(ws)} as ${JSON.stringify(sep)}`).toEqual({ name: 'a&b)', x: 1 })
        }
      }
    })

    it('inside a $with body encoded with encodeURIComponent', () => {
      for (const ws of whitespace) {
        const r = parseUrl('$with=' + encodeURIComponent(`posts(name=${ws}'a)'&$limit=2)`) + '&x=1')
        expect((r.controls.$with as { filter: unknown }[])[0].filter, label(ws)).toEqual({ name: 'a)' })
        expect(r.filter, label(ws)).toEqual({ x: 1 })
      }
    })

    it('a malformed or non-whitespace encoding before a quote opens nothing (and never throws)', () => {
      for (const enc of ['%C2', '%E3%80', '%', '%2', '%C0%A0', '%E0%80%A0', '%ZZ', '%80', '%2B', '%E2%80%8B', '%41']) {
        const raw = `a=${enc}'b&c'`
        expect(() => splitUrlSegments(raw), enc).not.toThrow()
        expect(splitUrlSegments(raw), enc).toEqual([`a=${enc}'b`, "c'"])
      }
      // `%2B` and U+200B (not whitespace to the lexer) leave the quote inside a word
      expect(parseUrl("a=x%2B'b&c=1").filter).toEqual({ a: "x+'b", c: 1 })
    })

    it('an unpaired quote after whitespace stays an ordinary character', () => {
      expect(parseUrl("$search=it%09's&x=1").controls.$search).toBe("it\t's")
      expect(parseUrl("$search=it%09's&x=1").filter).toEqual({ x: 1 })
    })
  })

  it('a condition on a bucket says conditions apply to aggregates only', () => {
    expect(() => parseUrl('$select=bucket(ts,month|x=1):m')).toThrow(
      'Malformed $select item "bucket(ts,month|x=1):m": a condition applies to aggregates only',
    )
  })
})

// WHY: a flag set on a field list is a property of the array. A numeric name
// stretched it to that length: a few bytes kept the process busy for seconds.
describe('parseUrl – $select is a list or a set of exclusions', () => {
  it('over several $select parameters too', () => {
    expect(parseUrl('$select=a&$select=b,c').controls.$select).toEqual(['a', 'b', 'c'])
    expect(parseUrl('$select=-a&$select=-3000000000').controls.$select).toEqual({
      a: 0,
      3000000000: 0,
    })
    for (const mixed of ['$select=a&$select=-b', '$select=-b&$select=a', '$select=count(*):n&$select=-b']) {
      expect(() => parseUrl(mixed), mixed).toThrow('$select either lists fields or excludes some (-field), not both')
    }
  })

  it('a numeric name after a list is refused at once', () => {
    const start = performance.now()
    for (const name of ['0', 'length', '4000000000', '30000000']) {
      expect(() => parseUrl(`$select=a&$select=-${name}`), name).toThrow(SyntaxError)
    }
    expect(performance.now() - start).toBeLessThan(200)
  })
})

// WHY: names every object inherits were taken for conditions already there, and
// setting `__proto__` stores nothing: the clause was lost without a word.
describe('parseUrl – names inherited from Object', () => {
  it('constructor and toString are ordinary field names', () => {
    expect(parseUrl('constructor=5&toString>1&a=1').filter).toEqual({
      constructor: 5,
      toString: { $gt: 1 },
      a: 1,
    })
    expect(parseUrl('constructor>1&constructor<5').filter).toEqual({
      constructor: { $gt: 1, $lt: 5 },
    })
  })

  it('__proto__ is refused', () => {
    for (const q of [
      '__proto__=5&a=1',
      '__proto__{1,2}',
      '1<__proto__<5',
      '$exists=__proto__',
      '__proto__=$some(a=1)',
      '$sort=-__proto__',
      '$select=-__proto__',
      '%5F_proto__=5',
    ]) {
      expect(() => parseUrl(q), q).toThrow('"__proto__" is not a field name')
    }
  })
})

// WHY: an empty list reads as "every column" further down, where a caller took
// the parameter for a projection.
describe('parseUrl – empty $select', () => {
  it('is as if absent', () => {
    for (const q of ['$select=', '$select', '$select=,', '$with=a($select=)']) {
      const { controls } = parseUrl(`x=1&${q}`)
      expect(controls.$select, q).toBeUndefined()
    }
    expect(parseUrl('$select=&$select=a').controls.$select).toEqual(['a'])
    expect(parseUrl('$select=a&$select=').controls.$select).toEqual(['a'])
  })
})

// WHY: every level scans its body again, so a few KB of nesting took seconds.
describe('parseUrl – $with nesting', () => {
  const nest = (levels: number) => `${'$with=a('.repeat(levels)}x=1${')'.repeat(levels)}`

  it('is accepted up to 32 levels', () => {
    let level = parseUrl(nest(32))
    for (let i = 0; i < 32; i++) level = level.controls.$with![0] as typeof level
    expect(level.filter).toEqual({ x: 1 })
  })

  it('is refused beyond, at once', () => {
    const start = performance.now()
    expect(() => parseUrl(nest(33))).toThrow('$with nested deeper than 32 levels')
    expect(() => parseUrl(nest(4000))).toThrow('$with nested deeper than 32 levels')
    expect(performance.now() - start).toBeLessThan(200)
  })
})
