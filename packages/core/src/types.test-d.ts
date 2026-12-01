import { describe, expectTypeOf, it } from 'vitest'
import type {
  AggregateControls,
  AggregateQuery,
  AggregateResult,
  BucketExpr,
  FilterExpr,
  NavOf,
  OwnOf,
  RelationPredicate,
  Uniquery,
  CalendarBucketLabel,
  InsightOp,
  ResolveAlias,
  SelectExpr,
  NumericKeys,
  NullsPlacement,
  UniqueryControls,
  ValidGroupBy,
  ValidAggSort,
  AggregateExpr,
  AggregateStage,
  NestedAggregateControls,
  NestedAggregateQuery,
  NestedAggregateResult,
  StageRow,
  ValidNested,
} from './types'

interface Ticket {
  status: string
  openedAt: number
  closedAt?: number
  reviewedAt: number | null
  points: number
}

declare function aggregate<const Q extends AggregateQuery<Ticket>>(
  q: Q & ValidGroupBy<Ticket, Q> & ValidAggSort<Ticket, Q>,
): Q['controls']['$select'] extends readonly (string | object)[]
  ? AggregateResult<Ticket, NonNullable<Q['controls']['$select']>>[]
  : never

describe('ResolveAlias', () => {
  it('uses $as when present', () => {
    expectTypeOf<ResolveAlias<{ $bucket: 'week'; $field: 'openedAt'; $as: 'wk' }>>().toEqualTypeOf<'wk'>()
    expectTypeOf<ResolveAlias<{ $fn: 'sum'; $field: 'points'; $as: 'total' }>>().toEqualTypeOf<'total'>()
  })

  it('defaults to {unit}_{field} for buckets and {fn}_{field} for aggregates', () => {
    expectTypeOf<ResolveAlias<{ $bucket: 'week'; $field: 'openedAt' }>>().toEqualTypeOf<'week_openedAt'>()
    expectTypeOf<ResolveAlias<{ $fn: 'sum'; $field: 'points' }>>().toEqualTypeOf<'sum_points'>()
  })

  it('spells count(*) as count_star, matching the runtime and the URL parser', () => {
    expectTypeOf<ResolveAlias<{ $fn: 'count'; $field: '*' }>>().toEqualTypeOf<'count_star'>()
  })

  it('defaults countDistinct to countDistinct_{field}', () => {
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: 'status' }>>().toEqualTypeOf<'countDistinct_status'>()
  })
})

describe('AggregateResult', () => {
  it('types a bucket as a label and aggregates as numbers', () => {
    type Sel = [{ $bucket: 'week'; $field: 'openedAt'; $as: 'week' }, { $fn: 'count'; $field: '*'; $as: 'n' }]
    expectTypeOf<keyof AggregateResult<Ticket, Sel>>().toEqualTypeOf<'week' | 'n'>()
    expectTypeOf<AggregateResult<Ticket, Sel>['n']>().toEqualTypeOf<number>()
    expectTypeOf<CalendarBucketLabel>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['week']>().toEqualTypeOf<string>()
  })

  it('adds no empty member without expression entries, so a typed row equals the written one', () => {
    type Sel = ['status', { $fn: 'count'; $field: '*'; $as: 'n' }, { $bucket: 'week'; $field: 'openedAt'; $as: 'week' }]
    expectTypeOf<AggregateResult<Ticket, Sel>>().toEqualTypeOf<
      { status: string } & { n: number } & { week: string }
    >()
  })

  it('types expression entries as number | null', () => {
    type Sel = [{ $fn: 'count'; $field: '*'; $as: 'n' }, { $expr: 'n'; $as: 'x' }]
    expectTypeOf<AggregateResult<Ticket, Sel>['x']>().toEqualTypeOf<number | null>()
  })

  it('uses the default bucket alias', () => {
    type Sel = [{ $bucket: 'week'; $field: 'openedAt' }, { $bucket: 'hour'; $field: 'openedAt' }, 'status']
    expectTypeOf<AggregateResult<Ticket, Sel>['week_openedAt']>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['hour_openedAt']>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['status']>().toEqualTypeOf<string>()
  })

  it('is nullable over an optional or nullable source', () => {
    type Sel = [{ $bucket: 'day'; $field: 'closedAt'; $as: 'closed' }, { $bucket: 'day'; $field: 'reviewedAt'; $as: 'reviewed' }]
    expectTypeOf<AggregateResult<Ticket, Sel>['closed']>().toEqualTypeOf<string | null>()
    expectTypeOf<AggregateResult<Ticket, Sel>['reviewed']>().toEqualTypeOf<string | null>()
  })

  it('infers through an aggregate() signature', () => {
    const rows = aggregate({
      controls: {
        $select: [
          { $bucket: 'week', $field: 'openedAt', $tz: 'Europe/Berlin', $weekStart: 'sun', $as: 'week' },
          'status',
          { $fn: 'count', $field: '*', $as: 'n' },
        ],
        $groupBy: ['week', 'status'],
      },
    })
    expectTypeOf(rows[0].week).toEqualTypeOf<string>()
    expectTypeOf(rows[0].status).toEqualTypeOf<string>()
    expectTypeOf(rows[0].n).toEqualTypeOf<number>()
  })

  it('types countDistinct as a number, under its default alias', () => {
    const rows = aggregate({
      controls: {
        $select: ['status', { $fn: 'countDistinct', $field: 'openedAt' }],
        $groupBy: ['status'],
      },
    })
    expectTypeOf(rows[0].countDistinct_openedAt).toEqualTypeOf<number>()
  })
})

describe('ValidGroupBy', () => {
  it('accepts dimensions and bucket aliases', () => {
    aggregate({
      controls: {
        $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $bucket: 'month', $field: 'openedAt' }],
        $groupBy: ['day', 'status', 'month_openedAt'],
      },
    })
  })

  it('rejects a typo and an undeclared alias', () => {
    aggregate({
      controls: {
        $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }],
        // @ts-expect-error — 'stauts' is neither a dimension nor a bucket alias
        $groupBy: ['day', 'stauts'],
      },
    })
    aggregate({
      controls: {
        $select: ['status'],
        // @ts-expect-error — no bucket declares the alias 'week'
        $groupBy: ['week'],
      },
    })
  })
})

describe('ValidAggSort (aggregate $sort keys)', () => {
  it('accepts a dimension, a computed alias, a default alias, bucket and expression aliases', () => {
    const rows = aggregate({
      controls: {
        $groupBy: ['status', 'week_openedAt', 'd'],
        $select: [
          'status',
          { $bucket: 'week', $field: 'openedAt' },
          { $bucket: 'day', $field: 'openedAt', $as: 'd' },
          { $fn: 'count', $field: '*' },
          { $fn: 'sum', $field: 'points', $as: 'total' },
          { $expr: { $op: '/', $args: ['total', 'count_star'] }, $as: 'avgPts' },
        ],
        $sort: { status: 1, week_openedAt: -1, d: 1, count_star: -1, total: -1, avgPts: 1 },
      },
    })
    expectTypeOf(rows[0].total).toEqualTypeOf<number>()
    // a $groupBy key that is not selected is a sort name too
    aggregate({
      controls: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }], $sort: { status: 1 } },
    })
  })

  it('rejects a misspelled key, at that key', () => {
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
        $sort: {
          n: -1,
          // @ts-expect-error — 'nn' is neither a $groupBy key nor a $select field or alias
          nn: 1,
        },
      },
    })
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'sum', $field: 'points', $as: 'total' }],
        $sort: {
          // @ts-expect-error — 'points' is a table field, not a column of the result
          points: 1,
        },
      },
    })
  })

  it('passes without $sort and for a query that is not a literal', () => {
    aggregate({ controls: { $groupBy: ['status'], $select: ['status'] } })
    expectTypeOf<ValidAggSort<Ticket, { controls: { $groupBy: ['status'] } }>>().toEqualTypeOf<unknown>()
    expectTypeOf<ValidAggSort<Ticket, AggregateQuery<Ticket>>>().toEqualTypeOf<unknown>()
  })

  it('passes a $sort whose keys are not literal (sort state)', () => {
    const order: Record<string, 1 | -1> = { n: -1 }
    aggregate({
      controls: { $groupBy: ['status'], $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }], $sort: order },
    })
    const key = 'n' as 'status' | 'n'
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
        $sort: { [key]: -1 as 1 | -1 },
      },
    })
    // a const literal computed key is still checked
    const typo = 'nn'
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
        // @ts-expect-error — 'nn' is not a column of the result
        $sort: { [typo]: 1 },
      },
    })
  })

  it('leaves a two-level query ($from) to the outer stage', () => {
    expectTypeOf<
      ValidAggSort<Ticket, { controls: { $from: { controls: { $groupBy: ['status'] } }; $sort: { anything: 1 } } }>
    >().toEqualTypeOf<unknown>()
  })
})

describe('AggregateResult: sum / avg over a decimal (string) field', () => {
  interface Sale {
    region: string
    /** a decimal, held as a string */
    total: string
    discount: string | null
    qty: number
    weight?: number
    raw: any
    meta: unknown
  }
  type Row = AggregateResult<
    Sale,
    [
      { $fn: 'sum'; $field: 'total'; $as: 'revenue' },
      { $fn: 'avg'; $field: 'total'; $as: 'avgTotal' },
      { $fn: 'sum'; $field: 'total' },
      { $fn: 'sum'; $field: 'discount'; $as: 'disc' },
      { $fn: 'sum'; $field: 'qty'; $as: 'units' },
      { $fn: 'avg'; $field: 'weight'; $as: 'avgWeight' },
      { $fn: 'sum'; $field: 'raw'; $as: 'r' },
      { $fn: 'avg'; $field: 'meta'; $as: 'm' },
      { $fn: 'count'; $field: 'total'; $as: 'n' },
      { $fn: 'countDistinct'; $field: 'total'; $as: 'nd' },
      { $fn: 'max'; $field: 'total'; $as: 'top' },
    ]
  >

  it('keeps the field type over a field that is not a number', () => {
    expectTypeOf<Row['revenue']>().toEqualTypeOf<string>()
    expectTypeOf<Row['avgTotal']>().toEqualTypeOf<string>()
    expectTypeOf<Row['sum_total']>().toEqualTypeOf<string>()
    expectTypeOf<Row['disc']>().toEqualTypeOf<string | null>()
  })

  it('stays number over a number field, an untyped field, and for count / countDistinct', () => {
    expectTypeOf<Row['units']>().toEqualTypeOf<number>()
    expectTypeOf<Row['avgWeight']>().toEqualTypeOf<number>()
    expectTypeOf<Row['r']>().toEqualTypeOf<number>()
    expectTypeOf<Row['m']>().toEqualTypeOf<number>()
    expectTypeOf<Row['n']>().toEqualTypeOf<number>()
    expectTypeOf<Row['nd']>().toEqualTypeOf<number>()
    expectTypeOf<Row['top']>().toEqualTypeOf<string>()
  })
})

describe('control types', () => {
  it('SelectExpr accepts BucketExpr in its array form', () => {
    expectTypeOf<BucketExpr<'openedAt'>>().toExtend<Extract<SelectExpr<Ticket>, unknown[]>[number]>()
    const sel: SelectExpr<Ticket> = ['status', { $bucket: 'day', $field: 'openedAt' }]
    expectTypeOf(sel).toExtend<SelectExpr<Ticket>>()
  })

  it('AggregateControls.$select constrains the bucket source to dimensions', () => {
    const ok: AggregateControls<Ticket, 'openedAt' | 'status'> = {
      $groupBy: ['day'],
      $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Ticket, 'openedAt' | 'status'>>()
    const bad: AggregateControls<Ticket, 'openedAt' | 'status'> = {
      $groupBy: ['day'],
      // @ts-expect-error — 'points' is not a dimension
      $select: [{ $bucket: 'day', $field: 'points', $as: 'day' }],
    }
    expectTypeOf(bad).toExtend<object>()
  })

  it('AggregateControls.$select: countDistinct over dimensions and measures, * only for count', () => {
    const ok: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      $select: [
        { $fn: 'count', $field: '*' },
        { $fn: 'countDistinct', $field: 'points' },
        { $fn: 'countDistinct', $field: 'status' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Ticket, 'status', 'points'>>()
    const notAField: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — 'openedAt' is neither a dimension nor a measure here
      $select: [{ $fn: 'countDistinct', $field: 'openedAt' }],
    }
    expectTypeOf(notAField).toExtend<object>()
    const dimSum: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — other aggregates stay limited to measures
      $select: [{ $fn: 'sum', $field: 'status' }],
    }
    expectTypeOf(dimSum).toExtend<object>()
    const bad: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — a distinct count needs a field
      $select: [{ $fn: 'countDistinct', $field: '*' }],
    }
    expectTypeOf(bad).toExtend<object>()
    const sumStar: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — only count accepts '*'
      $select: [{ $fn: 'sum', $field: '*' }],
    }
    expectTypeOf(sumStar).toExtend<object>()
  })

  it('rejects an unknown unit and week start', () => {
    // @ts-expect-error — not a BucketUnit
    const unit: BucketExpr = { $bucket: 'fortnight', $field: 'openedAt' }
    // @ts-expect-error — not a WeekStart
    const ws: BucketExpr = { $bucket: 'week', $field: 'openedAt', $weekStart: 'sunday' }
    expectTypeOf(unit).toExtend<BucketExpr>()
    expectTypeOf(ws).toExtend<BucketExpr>()
  })

  it('UniqueryControls.$groupBy admits a bucket alias', () => {
    const c: UniqueryControls<Ticket> = {
      $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }],
      $groupBy: ['day', 'status'],
    }
    expectTypeOf(c).toExtend<UniqueryControls<Ticket>>()
  })

  it("InsightOp includes '$bucket'", () => {
    expectTypeOf<'$bucket'>().toExtend<InsightOp>()
  })
})

describe('relational predicates', () => {
  interface TeamOwn { id: string; name: string }
  interface TeamT { __ownProps: TeamOwn; __navProps: {} }
  interface TicketOwn { key: string; teamId: string; status: string }
  type TicketNav = { team: TeamT; issues: IssueT[] }
  interface TicketT { __ownProps: TicketOwn; __navProps: TicketNav }
  interface IssueOwn { id: number; title: string; ticketKey: string | null }
  type IssueNav = { ticket: TicketT }
  interface IssueT { __ownProps: IssueOwn; __navProps: IssueNav }

  it('typed nav key accepts $some / $none over the target own props', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      title: 'x',
      ticket: { $some: { status: 'open', teamId: { $in: ['t1'] } }, $none: {} },
    }
    expectTypeOf(f).toExtend<FilterExpr<IssueOwn, IssueNav>>()
  })

  it('nests through the target nav props, including to-many targets', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      ticket: { $some: { team: { $none: { name: 'x' } }, issues: { $some: { title: 'y' } } } },
    }
    expectTypeOf(f).toExtend<FilterExpr<IssueOwn, IssueNav>>()
    const q: Uniquery<IssueOwn, IssueNav> = {
      filter: { $or: [{ ticket: { $some: { status: 'open' } } }, { $not: { ticket: { $none: {} } } }] },
    }
    expectTypeOf(q).toExtend<Uniquery<IssueOwn, IssueNav>>()
  })

  it('optional nav keys are typed through their target too', () => {
    type OptNav = { ticket?: TicketT; labels?: TicketT[] | null }
    const f: FilterExpr<IssueOwn, OptNav> = { ticket: { $some: { status: 'open' } }, labels: { $none: {} } }
    expectTypeOf(f).toExtend<FilterExpr<IssueOwn, OptNav>>()
    const bad: FilterExpr<IssueOwn, OptNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      ticket: { $some: { nope: 1 } },
    }
    expectTypeOf(bad).toExtend<object>()
  })

  it('rejects an unknown target field', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      ticket: { $some: { nope: 1 } },
    }
    expectTypeOf(f).toExtend<object>()
  })

  it('rejects $some on an own field', () => {
    const f: FilterExpr<IssueOwn, IssueNav> = {
      // @ts-expect-error — title is not a navigation field
      title: { $some: {} },
    }
    expectTypeOf(f).toExtend<object>()
  })

  it('$with sub-filters are typed through the target nav props', () => {
    const q: Uniquery<IssueOwn, IssueNav> = {
      controls: { $with: [{ name: 'ticket', filter: { team: { $some: { name: 'x' } } } }] },
    }
    expectTypeOf(q).toExtend<Uniquery<IssueOwn, IssueNav>>()
  })

  it('$with sub-filters on an OPTIONAL / nullable nav are fully typed through the target', () => {
    type OptNav = { ticket?: TicketT | null; issues?: IssueT[] }
    const ok: Uniquery<IssueOwn, OptNav> = {
      controls: {
        $with: [
          // nested predicate inside a $with filter compiles exactly like at the root
          { name: 'ticket', filter: { status: 'open', team: { $some: { name: 'x' } } } },
          { name: 'issues', filter: { title: 'y', ticket: { $none: {} } } },
        ],
      },
    }
    expectTypeOf(ok).toExtend<Uniquery<IssueOwn, OptNav>>()
    const badKey: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      controls: { $with: [{ name: 'ticket', filter: { nope: 1 } }] },
    }
    const badValue: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — status is a string
      controls: { $with: [{ name: 'ticket', filter: { status: 42 } }] },
    }
    expectTypeOf(badKey).toExtend<object>()
    expectTypeOf(badValue).toExtend<object>()
  })

  it('$with controls on an OPTIONAL / nullable nav are typed through the target', () => {
    type OptNav = { ticket?: TicketT | null; issues?: IssueT[] }
    const ok: Uniquery<IssueOwn, OptNav> = {
      controls: {
        $with: [
          { name: 'ticket', controls: { $select: ['status', 'teamId'], $sort: { key: 1 }, $nulls: { key: 'last' } } },
          { name: 'issues', controls: { $select: ['title'], $sort: { id: -1 }, $limit: 5 } },
        ],
      },
    }
    expectTypeOf(ok).toExtend<Uniquery<IssueOwn, OptNav>>()
    const badSelect: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — 'titel' is not an Issue field
      controls: { $with: [{ name: 'issues', controls: { $select: ['titel'] } }] },
    }
    const badSort: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — 'nope' is not a Ticket field
      controls: { $with: [{ name: 'ticket', controls: { $sort: { nope: 1 } } }] },
    }
    expectTypeOf(badSelect).toExtend<object>()
    expectTypeOf(badSort).toExtend<object>()
  })

  it('nested $with controls stay typed two levels deep through optional navs', () => {
    interface OptTicketT { __ownProps: TicketOwn; __navProps: { team?: TeamT; issues?: OptIssueT[] } }
    interface OptIssueT { __ownProps: IssueOwn; __navProps: { ticket?: OptTicketT | null } }
    type Nav = OptIssueT['__navProps']
    const ok: Uniquery<IssueOwn, Nav> = {
      controls: {
        $with: [
          {
            name: 'ticket',
            controls: {
              $select: ['status'],
              $with: ['team', { name: 'issues', filter: { title: 'x' }, controls: { $select: ['title'], $sort: { id: -1 } } }],
            },
          },
        ],
      },
    }
    expectTypeOf(ok).toExtend<Uniquery<IssueOwn, Nav>>()
    const badName: Uniquery<IssueOwn, Nav> = {
      controls: {
        $with: [
          {
            name: 'ticket',
            // @ts-expect-error — 'labels' is not a Ticket relation
            controls: { $with: ['labels'] },
          },
        ],
      },
    }
    const badField: Uniquery<IssueOwn, Nav> = {
      controls: {
        $with: [
          {
            name: 'ticket',
            controls: {
              $with: [
                // @ts-expect-error — 'titel' is not an Issue field
                { name: 'issues', controls: { $select: ['titel'] } },
              ],
            },
          },
        ],
      },
    }
    expectTypeOf(badName).toExtend<object>()
    expectTypeOf(badField).toExtend<object>()
  })

  it('a $with target without __ownProps keeps untyped controls', () => {
    interface PlainRow { a: number }
    type PlainNav = { rows?: PlainRow[] }
    const q: Uniquery<IssueOwn, PlainNav> = {
      controls: { $with: [{ name: 'rows', controls: { $select: ['anything'], $sort: { other: 1 } } }] },
    }
    expectTypeOf(q).toExtend<Uniquery<IssueOwn, PlainNav>>()
  })

  it('readonly to-many nav arrays type their operands through the element', () => {
    type RoNav = { issues: readonly IssueT[] }
    const ok: FilterExpr<TicketOwn, RoNav> = { issues: { $some: { title: 'x' } } }
    expectTypeOf(ok).toExtend<FilterExpr<TicketOwn, RoNav>>()
    const bad: FilterExpr<TicketOwn, RoNav> = {
      // @ts-expect-error — 'nope' is not an Issue field
      issues: { $some: { nope: 1 } },
    }
    expectTypeOf(bad).toExtend<object>()
  })

  it('OwnOf / NavOf do not distribute over a nullable entity', () => {
    expectTypeOf<OwnOf<TicketT | undefined>>().toEqualTypeOf<Record<string, unknown>>()
    expectTypeOf<OwnOf<TicketT>>().toEqualTypeOf<TicketOwn>()
    expectTypeOf<NavOf<TicketT | undefined>>().toEqualTypeOf<{}>()
    expectTypeOf<NavOf<TicketT>>().toEqualTypeOf<TicketNav>()
  })

  it('untyped filters are unchanged (any key, predicates allowed by shape)', () => {
    const a: FilterExpr = { anything: 1, 'a.b': { $gt: 2 } }
    const b: FilterExpr = { ticket: { $some: { x: 1 } } }
    const c: FilterExpr<IssueOwn> = { title: 'x' }
    expectTypeOf(a).toExtend<FilterExpr>()
    expectTypeOf(b).toExtend<FilterExpr>()
    expectTypeOf(c).toExtend<FilterExpr<IssueOwn>>()
    expectTypeOf<RelationPredicate>().toHaveProperty('$some')
  })

  it("InsightOp includes '$some' / '$none'", () => {
    expectTypeOf<'$some'>().toExtend<InsightOp>()
    expectTypeOf<'$none'>().toExtend<InsightOp>()
  })
})

describe('arithmetic expressions, first / last and $rowOrder', () => {
  const select = [
    'status',
    { $fn: 'sum', $expr: { $op: '*', $args: ['points', 2] }, $as: 'weighted' },
    { $expr: { $op: '/', $args: ['weighted', 'n'] }, $as: 'ratio' },
    { $fn: 'count', $field: '*', $as: 'n' },
    { $fn: 'first', $field: 'closedAt', $as: 'firstClosed' },
    { $fn: 'last', $field: 'status', $as: 'lastStatus' },
  ] as const
  type Sel = typeof select

  it('infers number | null for expressions and T[F] for first / last', () => {
    expectTypeOf<AggregateResult<Ticket, Sel>['weighted']>().toEqualTypeOf<number | null>()
    expectTypeOf<AggregateResult<Ticket, Sel>['ratio']>().toEqualTypeOf<number | null>()
    expectTypeOf<AggregateResult<Ticket, Sel>['n']>().toEqualTypeOf<number>()
    expectTypeOf<AggregateResult<Ticket, Sel>['firstClosed']>().toEqualTypeOf<number | undefined>()
    expectTypeOf<AggregateResult<Ticket, Sel>['lastStatus']>().toEqualTypeOf<string>()
    expectTypeOf<AggregateResult<Ticket, Sel>['status']>().toEqualTypeOf<string>()
  })

  it('resolves the alias of the new entries', () => {
    expectTypeOf<ResolveAlias<{ $expr: 1; $as: 'r' }>>().toEqualTypeOf<'r'>()
    expectTypeOf<ResolveAlias<{ $fn: 'sum'; $expr: 1; $as: 'r' }>>().toEqualTypeOf<'r'>()
    expectTypeOf<ResolveAlias<{ $fn: 'first'; $field: 'points' }>>().toEqualTypeOf<'first_points'>()
  })

  it('accepts the new entries and $rowOrder in the controls', () => {
    const q: AggregateQuery<Ticket> = {
      controls: {
        $groupBy: ['status'],
        $select: [
          'status',
          { $fn: 'first', $field: 'points', $as: 'f' },
          { $fn: 'sum', $expr: 'points', $as: 's' },
          { $expr: { $op: '+', $args: ['s', 1] }, $as: 'e' },
        ],
        $rowOrder: { openedAt: 1, points: -1 },
      },
    }
    expectTypeOf(q).toExtend<AggregateQuery<Ticket>>()
    const bad: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — direction must be 1 | -1
      $rowOrder: { openedAt: 2 },
    }
    expectTypeOf(bad).toExtend<object>()
    const ctl: UniqueryControls<Ticket> = { $rowOrder: { points: 1 } }
    expectTypeOf(ctl).toExtend<UniqueryControls<Ticket>>()
  })

  it("InsightOp includes 'first' and 'last'", () => {
    expectTypeOf<'first'>().toExtend<InsightOp>()
  })
})

describe('NumericKeys', () => {
  interface Row {
    id: number
    title: string
    price: number
    discount?: number | null
    flag: boolean
  }

  it('lists the numeric keys of a concrete record', () => {
    expectTypeOf<NumericKeys<Row>>().toEqualTypeOf<'id' | 'price' | 'discount'>()
  })

  it('falls back to string for an untyped record, any, or no numeric key', () => {
    expectTypeOf<NumericKeys<Record<string, unknown>>>().toEqualTypeOf<string>()
    expectTypeOf<NumericKeys<any>>().toEqualTypeOf<string>()
    expectTypeOf<NumericKeys<{ a: string }>>().toEqualTypeOf<string>()
  })

  it('types the operands of a row-level aggregate in SelectExpr<T>', () => {
    const ok: SelectExpr<Row> = [{ $fn: 'sum', $expr: { $op: '*', $args: ['price', 2] }, $as: 'x' }]
    expectTypeOf(ok).toExtend<SelectExpr<Row>>()
    // @ts-expect-error — `title` is not a numeric field
    const bad: SelectExpr<Row> = [{ $fn: 'sum', $expr: { $op: '*', $args: ['title', 2] }, $as: 'x' }]
    void bad
    // an untyped record keeps accepting any name
    const loose: SelectExpr = [{ $fn: 'sum', $expr: 'anything', $as: 'x' }]
    expectTypeOf(loose).toExtend<SelectExpr>()
  })

  // Why: the typed aggregate controls' rule — a typed table with no number field offers no
  // operand (number literals only); only an untyped table falls back to any name.
  it('allows only number literals in SelectExpr<T> for a typed table with no number field', () => {
    // @ts-expect-error — `amount` is a decimal, and the table has no number operand
    const bad: SelectExpr<Ledger> = [{ $fn: 'sum', $expr: 'amount', $as: 'x' }]
    const ctl: UniqueryControls<Ledger> = {
      // @ts-expect-error — `fee` is a long, in UniqueryControls.$select as well
      $select: [{ $fn: 'avg', $expr: { $op: '*', $args: ['fee', 2] }, $as: 'x' }],
    }
    const literal: SelectExpr<Ledger> = ['amount', { $fn: 'sum', $expr: { $op: '*', $args: [2, 3] }, $as: 'x' }]
    const anyTable: SelectExpr<any> = [{ $fn: 'sum', $expr: 'anything', $as: 'x' }]
    void bad
    void ctl
    expectTypeOf(literal).toExtend<SelectExpr<Ledger>>()
    expectTypeOf(anyTable).toExtend<SelectExpr<any>>()
  })
})

describe('$nulls', () => {
  it('constrains keys like $sort and values to first | last', () => {
    const ok: UniqueryControls<Ticket> = { $sort: { closedAt: -1 }, $nulls: { closedAt: 'last' } }
    expectTypeOf(ok).toExtend<UniqueryControls<Ticket>>()
    // @ts-expect-error — not a field of Ticket
    const badKey: UniqueryControls<Ticket> = { $nulls: { bogus: 'first' } }
    // @ts-expect-error — not a placement
    const badValue: UniqueryControls<Ticket> = { $nulls: { closedAt: 'middle' } }
    void badKey
    void badValue
    expectTypeOf<NonNullable<AggregateControls['$nulls']>>().toEqualTypeOf<Record<string, NullsPlacement>>()
  })
})

describe('countDistinct over several fields (FW-41)', () => {
  it('a field list only for countDistinct', () => {
    expectTypeOf<AggregateExpr<'countDistinct', 'a' | 'b'>['$field']>().toEqualTypeOf<'a' | 'b' | readonly ('a' | 'b')[]>()
    expectTypeOf<AggregateExpr<'sum', 'a'>['$field']>().toEqualTypeOf<'a'>()
    // untyped: any function name, so a list is admitted by shape (validation is core's)
    expectTypeOf<AggregateExpr['$field']>().toEqualTypeOf<string | readonly string[]>()
    const ok: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      $select: [{ $fn: 'countDistinct', $field: ['status', 'points'], $as: 'n' }],
    }
    expectTypeOf(ok).toExtend<object>()
    const notCd: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — only countDistinct takes a field list
      $select: [{ $fn: 'sum', $field: ['points'] }],
    }
    expectTypeOf(notCd).toExtend<object>()
    const notField: AggregateControls<Ticket, 'status', 'points'> = {
      $groupBy: ['status'],
      // @ts-expect-error — 'openedAt' is neither a dimension nor a measure here
      $select: [{ $fn: 'countDistinct', $field: ['status', 'openedAt'] }],
    }
    expectTypeOf(notField).toExtend<object>()
  })

  it('default alias joins the fields with _', () => {
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: readonly ['status', 'points'] }>>().toEqualTypeOf<'countDistinct_status_points'>()
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: ['a', 'b', 'c'] }>>().toEqualTypeOf<'countDistinct_a_b_c'>()
    expectTypeOf<ResolveAlias<{ $fn: 'countDistinct'; $field: string[] }>>().toEqualTypeOf<`countDistinct_${string}`>()
  })

  it('infers a number under the default alias through aggregate()', () => {
    const rows = aggregate({
      controls: {
        $select: ['status', { $fn: 'countDistinct', $field: ['openedAt', 'points'] }],
        $groupBy: ['status'],
      },
    })
    expectTypeOf(rows[0].countDistinct_openedAt_points).toEqualTypeOf<number>()
  })
})

describe('conditional aggregates (FW-43)', () => {
  it('$where is typed against the table in AggregateControls', () => {
    const ok: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      $select: [
        { $fn: 'count', $field: '*', $as: 'open', $where: { status: 'open', points: { $gt: 1 } } },
        { $fn: 'countDistinct', $field: ['status', 'points'], $as: 'n', $where: { $or: [{ points: 1 }, { closedAt: { $exists: true } }] } },
        { $fn: 'sum', $expr: { $op: '*', $args: ['points', 2] }, $as: 's', $where: { status: { $ne: 'x' } } },
      ],
    }
    expectTypeOf(ok).toExtend<object>()
    const badValue: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — points is a number
      $select: [{ $fn: 'count', $field: '*', $as: 'c', $where: { points: 'many' } }],
    }
    expectTypeOf(badValue).toExtend<object>()
    const badField: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — not a field of Ticket
      $select: [{ $fn: 'count', $field: '*', $as: 'c', $where: { nope: 1 } }],
    }
    expectTypeOf(badField).toExtend<object>()
  })

  it('a conditional aggregate is still typed as a number under its alias', () => {
    const rows = aggregate({
      controls: {
        $select: ['status', { $fn: 'count', $field: '*', $as: 'open', $where: { status: 'open' } }],
        $groupBy: ['status'],
      },
    })
    expectTypeOf(rows[0].open).toEqualTypeOf<number>()
  })
})

declare function nested<const Q extends NestedAggregateQuery<Ticket>>(
  q: Q & ValidNested<Ticket, Q>,
): NestedAggregateResult<Ticket, Q>[]

describe('two-level aggregates (FW-42)', () => {
  it('AggregateControls.$from is never: a nested query does not fit the single-level signature', () => {
    const single: AggregateControls<Ticket> = {
      $groupBy: [],
      // @ts-expect-error — $from belongs to NestedAggregateControls
      $from: { $groupBy: ['status'] },
    }
    expectTypeOf(single).toExtend<object>()
    expectTypeOf<NestedAggregateQuery<Ticket>>().not.toExtend<AggregateQuery<Ticket>>()
    expectTypeOf<AggregateQuery<Ticket>>().not.toExtend<NestedAggregateQuery<Ticket>>()
  })

  it('StageRow: $groupBy keys (selected or not) plus the computed entries', () => {
    type S = {
      $groupBy: ['status', 'day']
      $select: [
        { $bucket: 'day'; $field: 'openedAt'; $as: 'day' },
        { $fn: 'count'; $field: '*'; $as: 'n' },
        { $fn: 'max'; $field: 'closedAt'; $as: 'lastClosed' },
        { $fn: 'countDistinct'; $field: ['points', 'status'] },
      ]
    }
    expectTypeOf<StageRow<Ticket, S>>().toEqualTypeOf<{
      status: string
      day: string
      n: number
      lastClosed: number | undefined
      countDistinct_points_status: number
    }>()
  })

  it('infers the outer row through the inner columns', () => {
    const rows = nested({
      filter: { status: { $ne: 'closed' } },
      controls: {
        $from: {
          $groupBy: ['status', 'day'],
          $select: [
            { $bucket: 'day', $field: 'openedAt', $as: 'day' },
            { $fn: 'count', $field: '*', $as: 'n' },
            { $fn: 'count', $field: '*', $as: 'big', $where: { points: { $gt: 5 } } },
            { $fn: 'min', $field: 'openedAt', $as: 'firstAt' },
          ],
        },
        $groupBy: ['status', 'month'],
        $select: [
          'status',
          { $bucket: 'month', $field: 'firstAt', $as: 'month' },
          { $fn: 'avg', $field: 'n', $as: 'avgDaily' },
          { $fn: 'max', $field: 'day', $as: 'lastDay' },
          { $fn: 'count', $field: '*', $as: 'busyDays', $where: { big: { $gt: 0 } } },
          { $fn: 'countDistinct', $field: ['status', 'day'], $as: 'pairs' },
          { $fn: 'sum', $expr: { $op: '*', $args: ['n', 2] }, $as: 'twice', $where: { n: { $gt: 1 } } },
        ],
        $rowOrder: { day: 1 },
        $sort: { avgDaily: -1 },
        $limit: 10,
      },
    })
    expectTypeOf(rows[0].status).toEqualTypeOf<string>()
    expectTypeOf(rows[0].month).toEqualTypeOf<string>()
    expectTypeOf(rows[0].avgDaily).toEqualTypeOf<number>()
    expectTypeOf(rows[0].lastDay).toEqualTypeOf<string>()
    expectTypeOf(rows[0].busyDays).toEqualTypeOf<number>()
    expectTypeOf(rows[0].pairs).toEqualTypeOf<number>()
    expectTypeOf(rows[0].twice).toEqualTypeOf<number | null>()
  })

  it('ValidNested: an inner $groupBy entry must be a dimension or an inner bucket alias', () => {
    nested({
      controls: {
        $from: {
          // @ts-expect-error — 'stauts' is neither a dimension nor a bucket alias
          $groupBy: ['stauts'],
          $select: [{ $fn: 'count', $field: '*', $as: 'n' }],
        },
        $select: [{ $fn: 'avg', $field: 'n', $as: 'a' }],
      },
    })
  })

  it('ValidNested: outer names are inner columns only', () => {
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — 'points' is a table field, not an inner column
        $groupBy: ['points'],
        $select: [{ $fn: 'avg', $field: 'n', $as: 'a' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — a plain outer entry must be an inner column
        $select: ['points'],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — the aggregate's field must be an inner column
        $select: [{ $fn: 'max', $field: 'openedAt', $as: 'm' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — every field of a list must be an inner column
        $select: [{ $fn: 'countDistinct', $field: ['status', 'points'], $as: 'm' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — $where keys are inner columns at the outer level
        $select: [{ $fn: 'count', $field: '*', $as: 'c', $where: { $or: [{ n: 1 }, { points: 2 }] } }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
        $select: [{ $fn: 'count', $field: '*', $as: 'c' }],
        // @ts-expect-error — $rowOrder keys are inner columns
        $rowOrder: { openedAt: 1 },
      },
    })
  })

  it('ValidNested: sum / avg / expression operands must be numeric inner columns', () => {
    nested({
      controls: {
        $from: { $groupBy: ['status', 'day'], $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — 'status' is a string column
        $select: [{ $fn: 'sum', $field: 'status', $as: 's' }],
      },
    })
    nested({
      controls: {
        $from: { $groupBy: ['status', 'day'], $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $fn: 'count', $field: '*', $as: 'n' }] },
        // @ts-expect-error — 'day' is a bucket label
        $select: [{ $fn: 'avg', $expr: { $op: '+', $args: ['n', 'day'] }, $as: 's' }],
      },
    })
    nested({ controls: { $from: { $groupBy: ['status', 'day'], $select: [{ $bucket: 'day', $field: 'openedAt', $as: 'day' }, { $fn: 'count', $field: '*', $as: 'n' }] }, $select: [{ $fn: 'sum', $field: 'n', $as: 's' }, { $fn: 'min', $field: 'day', $as: 'd' }] } })
  })

  it('AggregateStage rejects controls that are not valid inside $from, and a second level', () => {
    const sorted: AggregateStage<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — no $sort inside $from
      $sort: { status: 1 },
    }
    const deeper: AggregateStage<Ticket> = {
      $groupBy: ['status'],
      // @ts-expect-error — depth is fixed at two
      $from: { $groupBy: ['status'] },
    }
    expectTypeOf(sorted).toExtend<object>()
    expectTypeOf(deeper).toExtend<object>()
    nested({
      controls: {
        // @ts-expect-error — depth is fixed at two (also through the generic signature)
        $from: { $groupBy: ['status'], $from: { $groupBy: ['points'] } },
        $select: [{ $fn: 'count', $field: '*', $as: 'c' }],
      },
    })
  })

  it('NestedAggregateControls: $from required, outer $groupBy optional, pass-through controls kept', () => {
    const c: NestedAggregateControls<Ticket> = {
      $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
      $select: [{ $fn: 'avg', $field: 'n', $as: 'a' }],
      $search: 'text',
    }
    expectTypeOf(c).toExtend<object>()
    // @ts-expect-error — $from is required
    const noFrom: NestedAggregateControls<Ticket> = { $select: [] }
    expectTypeOf(noFrom).toExtend<object>()
  })
})

// ── `long` fields, numeric `$expr` operands, two-level exact sums ──

/** atscript's `long` (a 64-bit integer kept as its digits) is declared `type long = string`. */
type long = string

interface Sale {
  region: string
  /** a decimal, held as a string */
  total: string
  /** a long, held as a string */
  views: long
  /** a nullable long */
  refund: long | null
  qty: number
  price: number
  /** a timestamp: a plain number to the types */
  soldAt: number
}

/** A table with no number field: a uuid id, a decimal and a long. */
interface Ledger {
  id: string
  /** a decimal, held as a string */
  amount: string
  fee: long
}

declare function aggregateSales<const Q extends AggregateQuery<Sale>>(
  q: Q & ValidGroupBy<Sale, Q>,
): Q['controls']['$select'] extends readonly (string | object)[]
  ? AggregateResult<Sale, NonNullable<Q['controls']['$select']>>[]
  : never

declare function nestedSales<const Q extends NestedAggregateQuery<Sale>>(
  q: Q & ValidNested<Sale, Q>,
): NestedAggregateResult<Sale, Q>[]

describe('AggregateResult over a long field', () => {
  type Row = AggregateResult<
    Sale,
    [
      { $fn: 'sum'; $field: 'views'; $as: 's' },
      { $fn: 'avg'; $field: 'views'; $as: 'a' },
      { $fn: 'min'; $field: 'views'; $as: 'lo' },
      { $fn: 'max'; $field: 'views'; $as: 'hi' },
      { $fn: 'sum'; $field: 'refund'; $as: 'r' },
      { $fn: 'first'; $field: 'refund'; $as: 'f' },
      { $fn: 'count'; $field: 'views'; $as: 'n' },
      { $fn: 'countDistinct'; $field: 'views'; $as: 'nd' },
    ]
  >

  // Why: a long is exact text on every adapter, so its sum / avg / min / max read back as text,
  // the rule decimals follow; typing them `number` would invite `a + b` concatenation.
  it('sum / avg / min / max / first keep the string type, nullable included', () => {
    expectTypeOf<Row['s']>().toEqualTypeOf<string>()
    expectTypeOf<Row['a']>().toEqualTypeOf<string>()
    expectTypeOf<Row['lo']>().toEqualTypeOf<string>()
    expectTypeOf<Row['hi']>().toEqualTypeOf<string>()
    expectTypeOf<Row['r']>().toEqualTypeOf<string | null>()
    expectTypeOf<Row['f']>().toEqualTypeOf<string | null>()
  })

  // Why: counting a long column is still a count.
  it('count / countDistinct stay numbers', () => {
    expectTypeOf<Row['n']>().toEqualTypeOf<number>()
    expectTypeOf<Row['nd']>().toEqualTypeOf<number>()
  })

  // Why: the same typing must hold through a generic aggregate() signature.
  it('infers through an aggregate() signature, under the default alias too', () => {
    const rows = aggregateSales({
      controls: { $groupBy: ['region'], $select: ['region', { $fn: 'sum', $field: 'views' }, { $fn: 'sum', $field: 'qty', $as: 'units' }] },
    })
    expectTypeOf(rows[0].sum_views).toEqualTypeOf<string>()
    expectTypeOf(rows[0].units).toEqualTypeOf<number>()
  })
})

describe('typed $expr operands are numeric measures', () => {
  // Why: number measures are the operands the runtime accepts.
  it('accepts number measures, in a node and bare', () => {
    const ok: AggregateControls<Sale> = {
      $groupBy: ['region'],
      $select: [
        { $fn: 'sum', $expr: { $op: '*', $args: ['price', 'qty'] }, $as: 'revenue' },
        { $fn: 'max', $expr: 'qty', $as: 'most' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Sale>>()
  })

  // Why: the runtime refuses a decimal or long operand (exact text is never a double operand);
  // the types must refuse it at compile time instead of letting it fail with a 400.
  it('refuses a decimal or a long measure as an operand', () => {
    const decimal: AggregateControls<Sale> = {
      $groupBy: ['region'],
      // @ts-expect-error — `total` is a decimal (a string), not an arithmetic operand
      $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['total', 'qty'] }, $as: 'x' }],
    }
    const long: AggregateControls<Sale> = {
      $groupBy: ['region'],
      // @ts-expect-error — `views` is a long (a string), not an arithmetic operand
      $select: [{ $fn: 'avg', $expr: 'views', $as: 'x' }],
    }
    expectTypeOf(decimal).toExtend<object>()
    expectTypeOf(long).toExtend<object>()
  })

  // Why: the operand set is the measures `M` narrowed to numbers, not every number field.
  it('stays within the measures given as M', () => {
    const notMeasure: AggregateControls<Sale, 'region', 'total' | 'qty'> = {
      $groupBy: ['region'],
      // @ts-expect-error — `price` is a number but not one of the measures
      $select: [{ $fn: 'sum', $expr: 'price', $as: 'x' }],
    }
    expectTypeOf(notMeasure).toExtend<object>()
  })

  // Why: the inner level of a two-level aggregate and a generic aggregate() signature use the same rule.
  it('applies inside $from and through an aggregate() signature', () => {
    const stage: AggregateStage<Sale> = {
      $groupBy: ['region'],
      // @ts-expect-error — `total` is not an arithmetic operand inside $from either
      $select: [{ $fn: 'sum', $expr: 'total', $as: 'x' }],
    }
    expectTypeOf(stage).toExtend<object>()
    // @ts-expect-error — `views` is a long
    aggregateSales({ controls: { $groupBy: ['region'], $select: [{ $fn: 'sum', $expr: { $op: '+', $args: ['views', 1] }, $as: 'x' }] } })
    const rows = aggregateSales({ controls: { $groupBy: ['region'], $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['price', 'qty'] }, $as: 'rev' }] } })
    expectTypeOf(rows[0].rev).toEqualTypeOf<number | null>()
  })

  // Why: a plain `sum` of a decimal / long is exact and allowed; only arithmetic is refused.
  it('keeps plain aggregates over decimal and long measures', () => {
    const ok: AggregateControls<Sale> = {
      $groupBy: ['region'],
      $select: [{ $fn: 'sum', $field: 'total' }, { $fn: 'avg', $field: 'views' }, { $fn: 'max', $field: 'refund' }],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Sale>>()
  })

  // Why: untyped controls cannot tell the kinds apart, so they stay open (the runtime decides);
  // a timestamp is a plain number to the types, so its runtime refusal stays a documented limitation.
  it('stays open for untyped controls and for timestamps', () => {
    const loose: AggregateControls = { $groupBy: ['g'], $select: [{ $fn: 'sum', $expr: 'anything', $as: 'x' }] }
    const anyTable: AggregateStage<any> = { $groupBy: ['g'], $select: [{ $fn: 'sum', $expr: 'anything', $as: 'x' }] }
    const stamp: AggregateControls<Sale> = { $groupBy: ['region'], $select: [{ $fn: 'max', $expr: 'soldAt', $as: 'x' }] }
    expectTypeOf(loose).toExtend<AggregateControls>()
    expectTypeOf(anyTable).toExtend<AggregateStage<any>>()
    expectTypeOf(stamp).toExtend<AggregateControls<Sale>>()
  })

  // Why: a typed table with no number field (a uuid id, decimal / long amounts) has no operand
  // to offer; only an untyped table falls back to any name.
  it('allows only number literals for a typed table with no number field', () => {
    const decimal: AggregateControls<Ledger> = {
      $groupBy: ['id'],
      // @ts-expect-error — `amount` is a decimal, and the table has no number operand
      $select: [{ $fn: 'sum', $expr: 'amount', $as: 'x' }],
    }
    const inner: AggregateStage<Ledger> = {
      $groupBy: ['id'],
      // @ts-expect-error — `fee` is a long, inside $from as well
      $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['fee', 2] }, $as: 'x' }],
    }
    const literal: AggregateControls<Ledger> = {
      $groupBy: ['id'],
      $select: [{ $fn: 'sum', $expr: { $op: '*', $args: [2, 3] }, $as: 'x' }, { $fn: 'sum', $field: 'amount' }],
    }
    expectTypeOf(decimal).toExtend<object>()
    expectTypeOf(inner).toExtend<object>()
    expectTypeOf(literal).toExtend<AggregateControls<Ledger>>()
  })
})

describe('two-level: an inner sum / avg of a decimal or long is no number', () => {
  // Why: summing or averaging an exact sum again, or doing arithmetic on it, would run
  // through doubles; the runtime refuses it too (`AGG_NESTED_NOT_NUMERIC`).
  it('refuses an outer sum / avg / expression over it', () => {
    nestedSales({
      controls: {
        $from: { $groupBy: ['region'], $select: [{ $fn: 'sum', $field: 'total', $as: 'revenue' }] },
        // @ts-expect-error — `revenue` is a sum of a decimal: a string column
        $select: [{ $fn: 'sum', $field: 'revenue', $as: 'x' }],
      },
    })
    nestedSales({
      controls: {
        $from: { $groupBy: ['region'], $select: [{ $fn: 'avg', $field: 'views', $as: 'avgViews' }] },
        // @ts-expect-error — `avgViews` is an avg of a long: a string column
        $select: [{ $fn: 'avg', $field: 'avgViews', $as: 'x' }],
      },
    })
    nestedSales({
      controls: {
        $from: { $groupBy: ['region'], $select: [{ $fn: 'sum', $field: 'views', $as: 'v' }] },
        // @ts-expect-error — an expression operand must be a numeric column
        $select: [{ $fn: 'sum', $expr: { $op: '*', $args: ['v', 2] }, $as: 'x' }],
      },
    })
  })

  // Why: only arithmetic over the exact column is refused; a sum of a number field stays numeric,
  // and max / countDistinct read any column (typed as the inner column).
  it('accepts a sum of a number column and non-arithmetic reads of the exact one', () => {
    const rows = nestedSales({
      controls: {
        $from: {
          $groupBy: ['region'],
          $select: [
            { $fn: 'sum', $field: 'total', $as: 'revenue' },
            { $fn: 'avg', $field: 'views', $as: 'avgViews' },
            { $fn: 'sum', $field: 'qty', $as: 'units' },
          ],
        },
        $select: [
          { $fn: 'sum', $field: 'units', $as: 'u' },
          { $fn: 'max', $field: 'revenue', $as: 'top' },
          { $fn: 'countDistinct', $field: 'avgViews', $as: 'd' },
        ],
      },
    })
    expectTypeOf(rows[0].u).toEqualTypeOf<number>()
    expectTypeOf(rows[0].top).toEqualTypeOf<string>()
    expectTypeOf(rows[0].d).toEqualTypeOf<number>()
  })
})
