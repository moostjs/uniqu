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
  ValidControls,
  ExactNumeric,
} from './types'

interface Ticket {
  status: string
  openedAt: number
  closedAt?: number
  reviewedAt: number | null
  points: number
}

declare function aggregate<const Q extends AggregateQuery<Ticket>>(
  q: Q & ValidGroupBy<Ticket, Q> & ValidAggSort<Ticket, Q> & ValidControls<AggregateControls<Ticket>, Q>,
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
    total: decimal
    discount: decimal | null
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
    expectTypeOf<Row['revenue']>().toEqualTypeOf<decimal>()
    expectTypeOf<Row['avgTotal']>().toEqualTypeOf<decimal>()
    expectTypeOf<Row['sum_total']>().toEqualTypeOf<decimal>()
    expectTypeOf<Row['disc']>().toEqualTypeOf<decimal | null>()
  })

  it('stays number over a number field, an untyped field, and for count / countDistinct', () => {
    expectTypeOf<Row['units']>().toEqualTypeOf<number>()
    expectTypeOf<Row['avgWeight']>().toEqualTypeOf<number>()
    expectTypeOf<Row['r']>().toEqualTypeOf<number>()
    expectTypeOf<Row['m']>().toEqualTypeOf<number>()
    expectTypeOf<Row['n']>().toEqualTypeOf<number>()
    expectTypeOf<Row['nd']>().toEqualTypeOf<number>()
    expectTypeOf<Row['top']>().toEqualTypeOf<decimal>()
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
      $select: [{ $fn: 'min', $field: 'status' }],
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
    const badKeyword: Uniquery<IssueOwn, OptNav> = {
      // @ts-expect-error — '$limitt' is not a control
      controls: { $with: [{ name: 'issues', controls: { $limit: 5, $limitt: 5 } }] },
    }
    expectTypeOf(badSelect).toExtend<object>()
    expectTypeOf(badSort).toExtend<object>()
    expectTypeOf(badKeyword).toExtend<object>()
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
  q: Q & ValidNested<Ticket, Q> & ValidControls<NestedAggregateControls<Ticket>, Q>,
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

  it('NestedAggregateControls: $from required, outer $groupBy optional, pass-through only untyped', () => {
    const c: NestedAggregateControls<Ticket> = {
      $from: { $groupBy: ['status'], $select: [{ $fn: 'count', $field: '*', $as: 'n' }] },
      $select: [{ $fn: 'avg', $field: 'n', $as: 'a' }],
    }
    expectTypeOf(c).toExtend<object>()
    const typedExtra: NestedAggregateControls<Ticket> = {
      $from: { $groupBy: ['status'] },
      // @ts-expect-error — typed controls are closed to the known keywords
      $search: 'text',
    }
    const untyped: NestedAggregateControls = { $from: { $groupBy: ['g'] }, $search: 'text' }
    expectTypeOf(typedExtra).toExtend<object>()
    expectTypeOf(untyped).toExtend<object>()
    // @ts-expect-error — $from is required
    const noFrom: NestedAggregateControls<Ticket> = { $select: [] }
    expectTypeOf(noFrom).toExtend<object>()
  })
})

// ── `long` fields, numeric `$expr` operands, two-level exact sums ──

/** A decimal and a 64-bit integer, both kept as their text and marked as exact numbers. */
type decimal = string & ExactNumeric
type long = string & ExactNumeric

interface Sale {
  region: string
  total: decimal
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
  amount: decimal
  fee: long
}

declare function aggregateSales<const Q extends AggregateQuery<Sale>>(
  q: Q & ValidGroupBy<Sale, Q> & ValidControls<AggregateControls<Sale>, Q>,
): Q['controls']['$select'] extends readonly (string | object)[]
  ? AggregateResult<Sale, NonNullable<Q['controls']['$select']>>[]
  : never

declare function nestedSales<const Q extends NestedAggregateQuery<Sale>>(
  q: Q & ValidNested<Sale, Q> & ValidControls<NestedAggregateControls<Sale>, Q>,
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
    expectTypeOf<Row['s']>().toEqualTypeOf<long>()
    expectTypeOf<Row['a']>().toEqualTypeOf<long>()
    expectTypeOf<Row['lo']>().toEqualTypeOf<long>()
    expectTypeOf<Row['hi']>().toEqualTypeOf<long>()
    expectTypeOf<Row['r']>().toEqualTypeOf<long | null>()
    expectTypeOf<Row['f']>().toEqualTypeOf<long | null>()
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
    expectTypeOf(rows[0].sum_views).toEqualTypeOf<long>()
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
    expectTypeOf(rows[0].top).toEqualTypeOf<decimal>()
    expectTypeOf(rows[0].d).toEqualTypeOf<number>()
  })
})

// ── closed typed controls, `sum` / `avg` field types ──

interface OwnerT {
  __ownProps: { id: string; name: string }
  __navProps: {}
}
declare function findPlain<const Q extends Uniquery<Ticket>>(q: Q): void
declare function findWithNav<const Q extends Uniquery<Ticket, { owner?: OwnerT | null }>>(q: Q): void

describe('typed controls are closed to the known keywords', () => {
  // Why: every keyword a typed query names must still compile after the closing.
  it('accepts every known keyword', () => {
    const read: UniqueryControls<Ticket> = {
      $sort: { points: -1 },
      $nulls: { closedAt: 'last' },
      $skip: 10,
      $limit: 5,
      $count: true,
      $select: ['status', 'points'],
      $groupBy: ['status'],
      $rowOrder: { openedAt: 1 },
      $having: { n: { $gt: 1 } },
      $with: ['anything'],
    }
    const agg: AggregateControls<Ticket> = {
      $groupBy: ['status'],
      $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
      $having: { n: { $gt: 1 } },
      $sort: { n: -1 },
      $rowOrder: { openedAt: 1 },
      $nulls: { n: 'last' },
      $skip: 0,
      $limit: 10,
      $count: true,
    }
    expectTypeOf(read).toExtend<UniqueryControls<Ticket>>()
    expectTypeOf(agg).toExtend<AggregateControls<Ticket>>()
  })

  // Why: a misspelled keyword used to pass through the `$`-keyword index signature unnoticed.
  it('rejects a misspelled keyword, alone or next to known ones', () => {
    // @ts-expect-error — '$sortt' is not a control
    const alone: UniqueryControls<Ticket> = { $sortt: { points: 1 } }
    const mixed: Uniquery<Ticket> = {
      controls: {
        $limit: 10,
        // @ts-expect-error — '$sortt' is not a control
        $sortt: { points: 1 },
      },
    }
    const agg: AggregateQuery<Ticket> = {
      controls: {
        $groupBy: ['status'],
        // @ts-expect-error — '$limt' is not a control
        $limt: 10,
      },
    }
    expectTypeOf(alone).toExtend<object>()
    expectTypeOf(mixed).toExtend<object>()
    expectTypeOf(agg).toExtend<object>()
  })

  // Why: an inferred type argument skips the excess-property check, but every known keyword is
  // optional, so a lone misspelled one shares no key with the typed controls and still fails.
  it('rejects a lone misspelled keyword in a generic signature, in a typed $with entry too', () => {
    // @ts-expect-error — '$sortt' is not a control
    findPlain({ controls: { $sortt: { points: 1 } } })
    // @ts-expect-error — '$limitt' is not a control
    findWithNav({ controls: { $with: [{ name: 'owner', controls: { $limitt: 1 } }] } })
    findPlain({ controls: { $sort: { points: 1 } } })
    findWithNav({ controls: { $with: [{ name: 'owner', controls: { $limit: 1, $sort: { name: 1 } } }] } })
  })

  // Why: extension keywords (a consumer's `$search`, a URL's `$page`) stay on the untyped path,
  // and a typed consumer declares its own in its controls type.
  it('passes any $-keyword through untyped controls; a consumer declares its own', () => {
    const read: UniqueryControls = { $search: 'text', $page: 2 }
    const agg: AggregateControls = { $groupBy: ['g'], $search: 'text' }
    const anyTable: AggregateControls<any> = { $groupBy: ['g'], $search: 'text' }
    const noKeys: Uniquery<{}> = { filter: {}, controls: { $threshold: 0.5 } }
    const own: UniqueryControls<Ticket> & { $search?: string } = { $search: 'text', $limit: 1 }
    expectTypeOf(read).toExtend<UniqueryControls>()
    expectTypeOf(agg).toExtend<AggregateControls>()
    expectTypeOf(anyTable).toExtend<object>()
    expectTypeOf(noKeys).toExtend<object>()
    expectTypeOf(own).toExtend<UniqueryControls<Ticket>>()
  })

  // Why: code that takes untyped controls (a URL builder, an adapter) must accept typed ones,
  // also over a generic entity type.
  it('keeps typed controls assignable to untyped ones', () => {
    expectTypeOf<UniqueryControls<Ticket>>().toExtend<UniqueryControls>()
    expectTypeOf<Uniquery<Ticket>>().toExtend<Uniquery>()
    expectTypeOf<AggregateControls<Ticket>>().toExtend<AggregateControls>()
    expectTypeOf<NestedAggregateControls<Ticket>>().toExtend<NestedAggregateControls>()
    function generic<E>(q: Uniquery<E>): Uniquery {
      return q
    }
    // Generic code adds a known keyword to controls it got.
    function limitOne<E>(q: Uniquery<E>): Uniquery<E> {
      return { ...q, controls: { ...q.controls, $limit: 1 } }
    }
    expectTypeOf(generic<Ticket>).toBeFunction()
    expectTypeOf(limitOne<Ticket>).toBeFunction()
  })
})

declare function find<const Q extends Uniquery<Ticket>>(q: Q & ValidControls<UniqueryControls<Ticket>, Q>): void

describe('ValidControls (generic signatures)', () => {
  // Why: an inferred type argument is not checked for unknown keys, so a closed constraint alone
  // lets `{ $limit, $sortt }` through; the check maps the unknown key to `never`.
  it('rejects a misspelled keyword next to known ones, at that key', () => {
    find({
      controls: {
        $limit: 10,
        // @ts-expect-error — '$sortt' is not a control
        $sortt: { points: 1 },
      },
    })
    aggregate({
      controls: {
        $groupBy: ['status'],
        $select: ['status'],
        // @ts-expect-error — '$selct' is not a control
        $selct: ['points'],
      },
    })
  })

  it('accepts known keywords, and a query without controls', () => {
    find({ filter: { status: 'open' }, controls: { $sort: { points: -1 }, $limit: 5, $select: ['status'] } })
    find({ filter: { status: 'open' } })
    expectTypeOf<ValidControls<UniqueryControls<Ticket>, Uniquery<Ticket>>>().toEqualTypeOf<unknown>()
  })

  // Why: controls built at run time (a `Record<string, unknown>`) have no literal keys to check;
  // the check must not map every key to `never`.
  it('passes controls whose keys are not literal', () => {
    const built: Record<string, unknown> = {}
    find({ controls: built })
    expectTypeOf<ValidControls<UniqueryControls<Ticket>, { controls: Record<string, unknown> }>>().toEqualTypeOf<unknown>()
  })

  // Why: a signature over several controls types accepts the keys of any member, not only the shared ones.
  it('counts every member of a union controls type', () => {
    type C = UniqueryControls<Ticket> | AggregateControls<Ticket>
    expectTypeOf<ValidControls<C, { controls: { $with: []; $limit: 1 } }>>().toEqualTypeOf<{
      controls: { $with: []; $limit: 1 }
    }>()
    expectTypeOf<ValidControls<C, { controls: { $groupBy: []; $limt: 1 } }>>().toEqualTypeOf<{
      controls: { $groupBy: []; $limt: never }
    }>()
  })

  // Why: a consumer's own keywords are checked against its own controls type; untyped controls stay open.
  it('follows the controls type given: extension keywords, untyped controls', () => {
    type Own = UniqueryControls<Ticket> & { $search?: string }
    expectTypeOf<ValidControls<Own, { controls: { $search: 'x'; $limit: 1 } }>>().toEqualTypeOf<{
      controls: { $search: 'x'; $limit: 1 }
    }>()
    expectTypeOf<ValidControls<Own, { controls: { $serach: 'x' } }>>().toEqualTypeOf<{ controls: { $serach: never } }>()
    expectTypeOf<ValidControls<UniqueryControls, { controls: { $anything: 1 } }>>().toEqualTypeOf<{
      controls: { $anything: 1 }
    }>()
  })
})

describe('sum / avg take number, decimal and long fields only', () => {
  interface Mixed {
    name: string
    active: boolean
    at: Date
    qty: number
    price?: number | null
    total: decimal
    views: long
    refund: long | null
    raw: any
    meta: unknown
  }

  // Why: numbers sum as numbers, decimals and longs exactly; an untyped field cannot be told apart.
  it('accepts number, decimal, long and untyped fields', () => {
    const ok: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      $select: [
        { $fn: 'sum', $field: 'qty' },
        { $fn: 'avg', $field: 'price' },
        { $fn: 'sum', $field: 'total' },
        { $fn: 'avg', $field: 'views' },
        { $fn: 'sum', $field: 'refund' },
        { $fn: 'sum', $field: 'raw' },
        { $fn: 'avg', $field: 'meta' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Mixed>>()
  })

  // Why: a string, a boolean or a date has no sum; the runtime would fail or answer nonsense.
  it('rejects a string, a boolean and a date field', () => {
    const str: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'name' is a plain string
      $select: [{ $fn: 'sum', $field: 'name' }],
    }
    const bool: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'active' is a boolean
      $select: [{ $fn: 'avg', $field: 'active' }],
    }
    const date: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'at' is a date
      $select: [{ $fn: 'sum', $field: 'at' }],
    }
    expectTypeOf(str).toExtend<object>()
    expectTypeOf(bool).toExtend<object>()
    expectTypeOf(date).toExtend<object>()
  })

  // Why: counting, min and max read any field.
  it('keeps count / min / max open to any field', () => {
    const ok: AggregateControls<Mixed> = {
      $groupBy: ['name'],
      $select: [
        { $fn: 'count', $field: 'name' },
        { $fn: 'min', $field: 'name' },
        { $fn: 'max', $field: 'active' },
        { $fn: 'min', $field: 'at' },
        { $fn: 'max', $field: 'total' },
      ],
    }
    expectTypeOf(ok).toExtend<AggregateControls<Mixed>>()
  })

  // Why: the inner level of a two-level aggregate and a generic aggregate() signature use the same rule;
  // the measures `M` still bound it.
  it('applies inside $from, through an aggregate() signature, and within the measures', () => {
    const stage: AggregateStage<Mixed> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'name' is a plain string inside $from as well
      $select: [{ $fn: 'sum', $field: 'name', $as: 's' }],
    }
    // @ts-expect-error — 'region' is a plain string
    aggregateSales({ controls: { $groupBy: ['region'], $select: [{ $fn: 'sum', $field: 'region' }] } })
    const measures: AggregateControls<Mixed, 'name', 'total'> = {
      $groupBy: ['name'],
      // @ts-expect-error — 'qty' holds numbers but is no measure here
      $select: [{ $fn: 'sum', $field: 'qty' }],
    }
    expectTypeOf(stage).toExtend<object>()
    expectTypeOf(measures).toExtend<object>()
  })

  // Why: untyped controls cannot tell field types apart, so they stay open (the runtime decides).
  it('stays open for untyped controls', () => {
    const loose: AggregateControls = { $groupBy: ['g'], $select: [{ $fn: 'sum', $field: 'anything' }] }
    expectTypeOf(loose).toExtend<AggregateControls>()
  })

  // Why: the marker is type-only, so a plain string value still fits a decimal / long field.
  it('keeps a plain string assignable to a marked type, and a plain string unmarked', () => {
    const d: decimal = '12.50'
    expectTypeOf(d).toExtend<string>()
    expectTypeOf<string>().not.toExtend<ExactNumeric>()
  })
})
