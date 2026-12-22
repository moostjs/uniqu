import { describe, it, expect } from 'vitest'
import { lex, tokens, type Token } from './tokens'

describe('Lexer', () => {
  it('should tokenize a simple query', () => {
    const tokens = lex('name=John&age>=18')
    expect(tokens).toEqual([
      { pos: 0, type: 'word', value: 'name' },
      { pos: 4, type: 'op-eq', value: '=' },
      { pos: 5, type: 'word', value: 'John' },
      { pos: 9, type: 'and', value: '&' },
      { pos: 10, type: 'word', value: 'age' },
      { pos: 13, type: 'op-gte', value: '>=' },
      { pos: 15, type: 'number', value: '18' },
    ])
  })

  it('should tokenize a free text', () => {
    const tokens = lex('name=John Doe')
    expect(tokens).toEqual([
      { pos: 0, type: 'word', value: 'name' },
      { pos: 4, type: 'op-eq', value: '=' },
      { pos: 5, type: 'string', value: 'John Doe' },
    ])
  })

  it('should tokenize a regex literal', () => {
    const tokens = lex('/^John/i')
    expect(tokens).toEqual([{ pos: 0, type: 'regex', value: '/^John/i' }])
  })

  it('should tokenize hex strings (e.g. ObjectId) as words, not numbers', () => {
    const tokens = lex('taskId=69aca32e434504011457636c')
    expect(tokens).toEqual([
      { pos: 0, type: 'word', value: 'taskId' },
      { pos: 6, type: 'op-eq', value: '=' },
      { pos: 7, type: 'word', value: '69aca32e434504011457636c' },
    ])
  })

  it('should tokenize a list', () => {
    const tokens = lex('role{Admin,Editor}')
    expect(tokens).toEqual([
      { pos: 0, type: 'word', value: 'role' },
      { pos: 4, type: 'lbrace', value: '{' },
      { pos: 5, type: 'word', value: 'Admin' },
      { pos: 10, type: 'comma', value: ',' },
      { pos: 11, type: 'word', value: 'Editor' },
      { pos: 17, type: 'rbrace', value: '}' },
    ])
  })

  it('should tokenize a list of quoted strings containing spaces', () => {
    const tokens = lex("city{'New York','Los Angeles'}")
    expect(tokens).toEqual([
      { pos: 0, type: 'word', value: 'city' },
      { pos: 4, type: 'lbrace', value: '{' },
      { pos: 5, type: 'string', value: "'New York'" },
      { pos: 15, type: 'comma', value: ',' },
      { pos: 16, type: 'string', value: "'Los Angeles'" },
      { pos: 29, type: 'rbrace', value: '}' },
    ])
  })
})

describe('Lexer – relational predicates', () => {
  it('lexes $some / $none as keywords followed by parens', () => {
    expect(lex('ticket=$some(status=open)').map((t) => t.type)).toEqual([
      'word', 'op-eq', 'keyword', 'lparen', 'word', 'op-eq', 'word', 'rparen',
    ])
    expect(lex('ticket=$none()').map((t) => t.value)).toEqual(['ticket', '=', '$none', '(', ')'])
  })
})

describe('Lexer – bare words with hyphens and literal prefixes', () => {
  it('lexes a bare word with interior hyphens as one string token', () => {
    expect(lex('status=in-progress')).toEqual([
      { pos: 0, type: 'word', value: 'status' },
      { pos: 6, type: 'op-eq', value: '=' },
      { pos: 7, type: 'string', value: 'in-progress' },
    ])
    expect(lex('d>=2026-01-01').map((t) => `${t.type}:${t.value}`)).toEqual([
      'word:d', 'op-gte:>=', 'string:2026-01-01',
    ])
  })

  it('lexes a bare local date-time as one string token', () => {
    expect(lex('h>=2026-03-29T14:00:30').map((t) => `${t.type}:${t.value}`)).toEqual([
      'word:h', 'op-gte:>=', 'string:2026-03-29T14:00:30',
    ])
  })

  it('keeps a leading - as a negative number', () => {
    expect(lex('a>-5').map((t) => `${t.type}:${t.value}`)).toEqual(['word:a', 'op-gt:>', 'number:-5'])
  })

  it('lexes a literal-prefixed word (nullable, trueish, 1.5.3) as one word', () => {
    for (const v of ['nullable', 'trueish', 'false_flag', 'null.x', '1.5.3', '5.']) {
      expect(lex(v), v).toEqual([{ pos: 0, type: 'word', value: v }])
    }
  })
})

describe('Lexer – a comma ends an unquoted value', () => {
  const kinds = (s: string) => lex(s).map((t) => `${t.type}:${t.value}`)

  it('splits a list whose items hold spaces', () => {
    expect(kinds('f{Paris,New York,Rome}')).toEqual([
      'word:f', 'lbrace:{', 'word:Paris', 'comma:,', 'string:New York', 'comma:,', 'word:Rome', 'rbrace:}',
    ])
    expect(kinds("f{Paris,'New York'}")).toEqual([
      'word:f', 'lbrace:{', 'word:Paris', 'comma:,', "string:'New York'", 'rbrace:}',
    ])
    expect(kinds('f{New York,Paris}')).toEqual([
      'word:f', 'lbrace:{', 'string:New York', 'comma:,', 'word:Paris', 'rbrace:}',
    ])
  })
})

describe('Lexer – first-char candidate table', () => {
  // Reference: try every definition, in order, on the remaining input.
  function lexFullScan(input: string): Token[] {
    const out: Token[] = []
    let idx = 0
    while (idx < input.length) {
      const rest = input.slice(idx)
      const def = tokens.find(({ r }) => r.test(rest))
      if (!def) throw new SyntaxError(`Unexpected char '${input[idx]}' at ${idx} --- ${input}`)
      const value = def.r.exec(rest)![0]
      if (def.type !== 'ws') out.push({ type: def.type, value, pos: idx })
      idx += value.length
    }
    return out
  }
  const outcome = (fn: (s: string) => Token[], s: string) => {
    try {
      return fn(s)
    } catch (error) {
      return String(error)
    }
  }

  it('lexes exactly like a full ordered scan of every definition', () => {
    const chars = [..."ab1_.-0 9'\\/=<>!~^&(){},$+:TZtfnul%\t\n", 'é', 'а', '😀', ...String.fromCharCode(0xa0, 0x3000)]
    const atoms = [
      'true', 'false', 'null', 'nullable', '0', '-0', '007', '-12.34', '1.5.3', '2026-01-01',
      '2026-01-01T10:30', '2026-01-01T10:30:59', 'in-progress', "'New York'", "'it\\'s'",
      '/^Jo/i', '/a\\/b/u', '$exists', '$!exists', 'John Doe', 'a+b', 'é', 'Привет мир',
      '!=', '>=', '<=', '~=', '!',
    ]
    let seed = 42
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) >>> 0
      return Math.floor((seed / 2 ** 32) * n)
    }
    for (let i = 0; i < 5000; i++) {
      let s = ''
      for (let j = 1 + rnd(8); j > 0; j--) s += rnd(2) ? chars[rnd(chars.length)] : atoms[rnd(atoms.length)]
      expect(outcome(lex, s), JSON.stringify(s)).toEqual(outcome(lexFullScan, s))
    }
  })
})
