# @uniqu/core

<p align="center">
  <img src="../../logo.svg" alt="uniqu" height="80">
</p>

Canonical query format types and transport-agnostic utilities for the Uniqu query representation.

## Install

```bash
pnpm add @uniqu/core
```

## Query Format

A `Uniquery` consists of a **filter** (recursive expression tree) and **controls** (pagination, projection, sorting):

```ts
import type { Uniquery, FilterExpr } from '@uniqu/core'

const query: Uniquery = {
  filter: {
    age: { $gte: 18, $lte: 30 },
    status: { $ne: 'DELETED' },
    role: { $in: ['Admin', 'Editor'] },
  },
  controls: {
    $sort: { createdAt: -1 },
    $limit: 20,
    $select: ['name', 'email'],
  },
}
```

### Filter Expressions

A `FilterExpr` is a **comparison node** (leaf), a **logical node** (branch), or a mix of both in one object (see [below](#mixing-comparison-fields-with-logical-operators)):

```ts
// Comparison — one or more field conditions
{ age: { $gte: 18 }, status: 'active' }

// Bare primitive is implicit $eq
{ name: 'John' }  // equivalent to { name: { $eq: 'John' } }

// Logical — $and / $or wrapping child expressions
{ $or: [
  { age: { $gt: 25 } },
  { status: 'VIP' },
]}

// Negation — $not wrapping a single child
{ $not: { status: 'DELETED' } }
```

#### Mixing comparison fields with logical operators

Comparison fields and logical operators may appear in the **same** object. All
members of an object are combined with an implicit **AND**, in key order
(MongoDB semantics):

```ts
// Both the field conditions and the $or branch apply
{ id: 101, nextRefreshAt: { $lte: now }, $or: [{ status: 'a' }, { status: 'b' }] }

// …is equivalent to
{ $and: [
  { id: 101, nextRefreshAt: { $lte: now } },
  { $or: [{ status: 'a' }, { status: 'b' }] },
]}
```

The same holds for `$and` and `$not` members, and for several logical keys in
one object — each is simply another AND member: `{ a: 1, $and: [...], $or: [...] }`
means `a = 1` AND the `$and` branch AND the `$or` branch.

### Comparison Operators

| Operator | Description | Value Type |
|----------|-------------|------------|
| `$eq` | Equal (implicit when bare value) | `Primitive` |
| `$ne` | Not equal | `Primitive` |
| `$gt` | Greater than | `Primitive` |
| `$gte` | Greater than or equal | `Primitive` |
| `$lt` | Less than | `Primitive` |
| `$lte` | Less than or equal | `Primitive` |
| `$in` | In list | `Primitive[]` |
| `$nin` | Not in list | `Primitive[]` |
| `$regex` | Regular expression match | `RegExp \| string` |
| `$exists` | Field existence check | `boolean` |
| `$size` | Array length (array fields only) | `number` |

`Primitive` = `string | number | boolean | null | RegExp | Date`

> **Note on `Date`:** `Date` is included for direct code usage (e.g. `{ createdAt: { $gt: new Date() } }`). The URL parser produces ISO strings, not `Date` instances. Adapters are responsible for converting `Date` to their native format (`.toISOString()` for SQL, native `Date` for MongoDB).

#### Array fields

On a field that holds an array, a filter tests the array's **elements** (containment, MongoDB semantics). The comparand is an element, never the whole array: a list as a field's value (`{ tags: ['a', 'b'] }`) is not a valid filter.

```ts
{ tags: 'urgent' }                        // tags contains 'urgent'
{ tags: { $in: ['urgent', 'blocked'] } }  // some element is 'urgent' or 'blocked'
{ tags: { $ne: 'archived' } }             // no element is 'archived'
{ tags: { $nin: ['spam', 'test'] } }      // no element is 'spam' or 'test'
{ scores: { $gte: 90 } }                  // some element is >= 90
{ tags: { $size: 0 } }                    // tags is an empty array
```

`$size` compares the array's length. It matches only a field that holds an array, so `{ tags: { $size: 0 } }` does not match a row where `tags` is missing. For "empty or missing", combine it with `$exists`:

```ts
{ $or: [{ tags: { $exists: false } }, { tags: { $size: 0 } }] }
```

`$size` has no URL syntax in `@uniqu/url`; write it in code or JSON.

### Controls

| Field | Type | Description |
|-------|------|-------------|
| `$sort` | `Record<string, 1 \| -1>` | Sort fields (1 = asc, -1 = desc) |
| `$skip` | `number` | Skip N results |
| `$limit` | `number` | Limit to N results |
| `$count` | `boolean` | Request total count |
| `$select` | `SelectExpr<T>` | Field projection — array of strings/aggregates for inclusion, object for exclusion/mixed |
| `$rowOrder` | `Record<string, 1 \| -1>` | Row order inside each group for `first()` / `last()` — see [representative row](#representative-row-first--last-and-roworder) |
| `$nulls` | `Record<string, 'first' \| 'last'>` | Opt-in NULL placement for `$sort` / `$rowOrder` keys: NULL and missing values go before (`'first'`) or after (`'last'`) the rest, whatever the direction. Keys without an entry keep the backend's default. One map serves both controls. An entry for a key that is not ordered by has no effect — rejecting it, and rejecting a placement the backend cannot honor, is the consumer's call |
| `$groupBy` | `string[]` | Fields — or [calendar bucket](#calendar-buckets-bucketexpr) aliases — to group by for aggregate queries |
| `$having` | `FilterExpr` | Post-aggregation filter on aliases and dimension fields |
| `$with` | `(WithRelation \| string)[]` | Relations to populate alongside the primary query |
| `$<custom>` | `unknown` | Arbitrary pass-through keywords, in untyped controls only (see [Type-Safe Controls](#type-safe-controls)) |

### Relation Loading (`$with`)

`$with` declares which relations to populate alongside the primary query. Each entry can be a **string** (relation name only) or a full **object** (a `WithRelation` sub-query with its own `filter`, `controls`, and `insights`):

```ts
import type { Uniquery, WithRelation } from '@uniqu/core'

const query: Uniquery = {
  filter: { status: 'active' },
  controls: {
    $with: [
      // String shorthand — just the relation name
      'profile',
      // Object form — full sub-query
      {
        name: 'posts',
        filter: { status: 'published' },
        controls: {
          $sort: { createdAt: -1 },
          $limit: 5,
          $select: ['title', 'body'],
          $with: [
            { name: 'comments', filter: {}, controls: { $limit: 10 } },
            'author',
          ],
        },
      },
    ],
  },
}
```

`WithRelation` is a `Uniquery` with a required `name`:

```ts
type WithRelation = Uniquery & { name: string }
```

The `Uniquery` type itself has an optional `name` — when present it is a nested relation, when absent it is the root query. This means every `$with` object entry is a self-contained query with its own `filter`, `controls` (including `$sort`, `$skip`, `$limit`, `$select`, nested `$with`, and, for an untyped target, pass-through keywords), and optional `insights`. The structure is recursive to any depth.

When a `Nav` generic is provided, string entries and `name` fields are constrained to `keyof Nav & string`, and each object entry's `filter` and `controls` are typed by the relation's target (its `__ownProps` and `__navProps`, through optional / nullable nav props and to-many arrays, at every `$with` level). Without a generic, any string is accepted.

Uniqu is a query parser, not an ORM. It records what was requested — the consumer (e.g. a database adapter) decides how to execute it (JOINs, subqueries, separate queries), validates relation names against its schema, and enforces depth/security limits.

### Relational Predicates (`$some` / `$none`)

A navigation field in a filter takes a relational predicate: an operator map that filters the **parent** rows by the existence of related rows. The operand is a filter on the related entity — its keys are the target's fields:

```ts
const query: Uniquery = {
  filter: {
    // issues whose ticket is open and belongs to team t1 or t2
    ticket: { $some: { teamId: { $in: ['t1', 't2'] }, status: 'open' } },
    // ... and that have no labels named "wontfix"
    labels: { $none: { name: 'wontfix' } },
  },
}
```

| Operator | Matches a parent row when |
|----------|---------------------------|
| `$some: F` | at least one related row matches `F` |
| `$none: F` | no related row matches `F` |
| `$some: {}` | it has any related row |
| `$none: {}` | it has no related row |

- One meaning for to-one and to-many relations. Several operators on one key are ANDed (`{ ticket: { $some: A, $none: B } }`).
- The operand may hold predicates on the target's own navigation fields (`{ ticket: { $some: { team: { $none: { name: 'x' } } } } }`).
- There is no `$every`: "every related row matches `F`" is `$none: { $not: F }`.
- Predicates sit anywhere a comparison can — under `$and` / `$or` / `$not`, and inside `$with` sub-query filters.
- `$with` and predicates are independent: `$with` filters the **loaded children**, a predicate filters the **parents**.

Uniqu defines the shape only. Which relations exist, how a predicate is executed (SQL `EXISTS`, a `$lookup`, …) and which callers may use it is the consumer's decision.

### Aggregation (`$groupBy` + `$select`)

`$groupBy` declares grouping fields. Aggregate functions appear as `AggregateExpr` objects in the `$select` array alongside plain field names:

```ts
import type { Uniquery, AggregateExpr } from '@uniqu/core'

const query: Uniquery = {
  filter: { status: 'active' },
  controls: {
    $select: [
      'currency',
      { $fn: 'sum', $field: 'amount', $as: 'total' },
      { $fn: 'count', $field: '*', $as: 'count' },
    ],
    $groupBy: ['currency'],
    $sort: { total: -1 },
    $limit: 10,
  },
}
```

`AggregateExpr` has these fields:

```ts
interface AggregateExpr {
  $fn: AggregateFn | (string & {})  // 'sum' | 'count' | 'countDistinct' | 'avg' | 'min' | 'max' | 'first' | 'last' | custom
  $field: string | readonly string[] // field name, '*' for count(*), or a list of fields (countDistinct only)
  $as?: string                       // alias for the result; required with $where
  $where?: FilterExpr                // conditional aggregate: only matching rows are aggregated
}
```

Known functions are `sum`, `count`, `countDistinct`, `avg`, `min`, `max`, `first`, `last` (`AggregateFn`), but `$fn` accepts any string for extensibility — consumers validate and execute supported functions. `AGGREGATE_FNS` lists the known names at runtime and `isAggregateFn(name)` checks one.

In typed controls `sum` / `avg` take only a measure that holds numbers: a `number` field or a string type marked `ExactNumeric` (an exact decimal or a 64-bit `long` kept as text, `type decimal = string & ExactNumeric`); a plain `string`, a `boolean` or a `Date` field is a compile error. The marker is type-only, so a plain string value still fits a marked field. `count` / `min` / `max` take any measure, and untyped controls take any field.

`countDistinct` counts the distinct non-null values of `$field`; the result is a number. In `AggregateControls` it may target a dimension or a measure field (other aggregates take measures only). Only `count` accepts `'*'` (`STAR_AGGREGATE_FNS`): `countDistinct(*)` is not valid.

**`countDistinct` over several fields.** `$field` may be a list of fields for `countDistinct` only (every other function takes one field). It counts distinct combinations, and a row where any listed field is NULL is not counted, as SQL's `COUNT(DISTINCT a, b)` does. The list must be non-empty, with distinct field names and no `'*'`; a one-field list is the same as the field.

```ts
{ $fn: 'countDistinct', $field: ['userId', 'day'], $as: 'userDays' }
```

Its default alias joins the fields with `_`: `countDistinct_userId_day`. That can equal the default alias of a single field named `userId_day`, so `resolveBuckets` rejects a field-list alias that duplicates another computed alias or names a field. Give it a `$as` when it shares a query with such a field.

**Conditional aggregates (`$where`).** Any aggregate, including `count` over `'*'`, `countDistinct`, `first` / `last` and the expression aggregates below, may carry `$where`: a `FilterExpr` in the same language as the query `filter`. Only the rows matching it are counted or summed, while the group still holds every row the query filter keeps. A conditional aggregate needs an explicit `$as`, because its default alias would equal the unconditional one. `$where` is not valid on a calendar bucket or a group-level expression.

```ts
{
  $groupBy: ['projectId'],
  $select: [
    'projectId',
    { $fn: 'count', $field: '*', $as: 'total' },
    { $fn: 'count', $field: '*', $as: 'estimated', $where: { status: 'ESTIMATED' } },
    { $fn: 'sum', $field: 'hours', $as: 'billable', $where: { $or: [{ billable: true }, { kind: 'support' }] } },
  ],
}
```

A group may hold no row that matches the condition. Then a conditional `count` / `countDistinct` is `0` and every other conditional aggregate is `null` (SQL's `FILTER`), so `AggregateResult` types those `| null` in a grouped query too: `billable` above is `number | null`, `estimated` stays `number`. A `$where` that may be `undefined` (`flag ? { … } : undefined`, a `FilterExpr<T> | undefined` variable) counts as a condition.

In `AggregateControls<T>` the condition is typed as `FilterExpr<T>`. `computeInsights` reports its fields exactly like `filter` fields (comparison operators, relational predicates), so a gate that checks which fields may be filtered covers conditional aggregates too: a condition cannot probe a field the filter could not. Validation checks the condition's whole structure (`$and` / `$or` are lists of filter objects, `$not` is a filter object, a field holds a value or an operator object, recursively).

Aliases starting with `__as_` (`RESERVED_ALIAS_PREFIX`) are reserved for the engine's internal column names and rejected. A `$select` expression may refer to other aliases, but a chain of more than 1024 expressions referring to each other (`MAX_EXPR_CHAIN`) is rejected as too deep.

Without `$as`, an entry's alias is `${fn}_${field}` (`count(*)` → `count_star`, `countDistinct(customerId)` → `countDistinct_customerId`, `countDistinct` over `['a', 'b']` → `countDistinct_a_b`). `resolveAlias(expr)` applies that rule for aggregates and buckets alike — use it instead of re-deriving aliases.

#### Arithmetic expressions (`ArithExpr`)

A closed arithmetic grammar for aggregates over expressions and for expressions over other aggregates. `ArithExpr` is a number literal, a name, or an operator node:

```ts
type ArithExpr =
  | number
  | string                                                       // a name
  | { $op: '+' | '-' | '*' | '/'; $args: [ArithExpr, ArithExpr] }
  | { $op: '-'; $args: [ArithExpr] }                             // negation
  | { $op: 'coalesce'; $args: [ArithExpr, ArithExpr, ...ArithExpr[]] }
```

Two `$select` entry kinds use it; both require `$as`:

```ts
{ $fn: 'sum', $expr: { $op: '*', $args: ['price', 'qty'] }, $as: 'revenue' }   // AggregateOfExpr: row-level, $fn is sum | avg | min | max
{ $expr: { $op: '/', $args: ['est', 'open'] }, $as: 'avgEst' }                  // SelectArithExpr: group-level
```

A row-level expression's names are fields of the row. A group-level expression's names are the aliases of other numeric entries (aggregates, `first` / `last`, other expressions, in any order, without cycles) or plain `$groupBy` fields; it is evaluated after grouping, and an inline aggregate call (`sum(a)/count(*)`) is not part of the grammar. Both entry kinds are valid in grouped queries only, and an expression alias cannot be a `$groupBy` entry. Results are typed `number | null` in `AggregateResult`. `isAggregateOfExpr` and `isSelectArithExpr` tell the kinds apart (`isAggregateExpr` stays strict: it needs a `$field` that is a string or a list of strings). `NumericKeys<T>` lists the number-valued keys of `T`. In a typed `$select` (`SelectExpr<T>`, and the measures of `AggregateControls` / `AggregateStage`), a row-level expression reads only fields that hold numbers: a field held as a string, such as an exact decimal or a 64-bit `long`, is a compile error as an operand (arithmetic runs in doubles); a plain aggregate over it follows the field rules above. A timestamp is a plain `number` to the types, so a consumer that refuses timestamp operands does so at run time only. A typed table with no number field has no operand to offer (number literals only); an untyped table accepts any name.

One grammar serves JSON users and the URL:

```ts
import { parseArith, formatArith, arithNames, arithNullable, validateArith } from '@uniqu/core'

parseArith('open*10+sevMax')             // { $op: '+', $args: [{ $op: '*', $args: ['open', 10] }, 'sevMax'] }
formatArith(expr)                        // 'open*10+sevMax'
formatArith(expr, { encodePlus: true })  // 'open*10%2BsevMax' (for a URL)
```

- `parseArith(text)`: `+ - * /` (left-associative, `*` `/` bind tighter), unary `-`, parentheses, number literals (`2`, `0.5`, `1e3`), names (`[A-Za-z_][\w.]*`) and `coalesce(a, b, …)`. A `-` directly before a number in operand position is a negative literal; `-(5)` is a negation node. Whitespace is skipped. It throws `SyntaxError` with the offset (missing operator, unbalanced paren, unknown function, a literal that underflows to 0).
- `formatArith(expr, { encodePlus? })`: canonical text with minimal parentheses (`a-(b-c)` keeps them), the inverse of `parseArith`: `parseArith(formatArith(x))` deep-equals `x`. It throws `TypeError` for a malformed expression.
- `arithNames(expr)`: the distinct names, in first-use order. `arithNullable(expr, isNullable)`: whether the result may be NULL (a `/`, a nullable name, or a `coalesce` whose arguments are all nullable).
- `validateArith(expr)`: schema-free rules as `QueryIssue[]`: operators and arities (`-` takes 1 or 2 arguments, `coalesce` at least 2, the rest 2), identifier names, finite literals within `Number.MAX_SAFE_INTEGER`, at least one name (a constant is rejected), and at most `ARITH_MAX_NODES` (64) nodes and `ARITH_MAX_DEPTH` (16) levels. The limits are a guard: the URL is user input.

`+` and `*` take exactly two arguments, like the other binary operators. To build a longer sum or product, use `arithAdd(...terms)` / `arithMul(...terms)`: they fold the terms left, so the result deep-equals what `parseArith` returns for `a+b+c+d`, one term is returned as is (unless it is already deeper than `ARITH_MAX_DEPTH`, which throws), and none throws `TypeError`.

```ts
import { arithAdd, arithMul } from '@uniqu/core'

// A weighted sum of four columns: same tree as parseArith('w1*t1+w2*t2+w3*t3+w4*t4')
const score = arithAdd(arithMul('w1', 't1'), arithMul('w2', 't2'), arithMul('w3', 't3'), arithMul('w4', 't4'))
```

Each extra term adds one nesting level, so a builder throws `RangeError` when the result would be deeper than `ARITH_MAX_DEPTH` (16): at most 16 plain terms in one call. For more, group them (`arithAdd(arithAdd(a, b, c), arithAdd(d, e, f))`); a grouped tree no longer deep-equals the flat parse, and `formatArith` prints it with parentheses. `ARITH_MAX_NODES` (64) still caps the whole expression.

Semantics are the consumer's (a typical engine uses IEEE doubles, NULL propagates, and division by zero gives NULL).

#### Representative row: `first` / `last` and `$rowOrder`

`first` / `last` read one field of a representative row of each group. The row is chosen by the query's `$rowOrder` control (same shape as `$sort`) and is the same row for every `first()`; every `last()` reads the opposite end. `$rowOrder` is required when `first` / `last` is used and rejected otherwise; `first(*)` is not valid. Results are typed as the field (like `min` / `max`).

```ts
{
  $groupBy: ['ticketId'],
  $select: ['ticketId', { $fn: 'first', $field: 'title', $as: 'oldestTitle' }, { $fn: 'last', $field: 'raisedAt', $as: 'newestAt' }],
  $rowOrder: { raisedAt: 1 },
}
```

#### Calendar buckets (`BucketExpr`)

A bucket groups a timestamp field (epoch milliseconds) by local hour, calendar day, week, month, quarter or year in a chosen time zone. It is a computed entry in `$select` with an alias, and `$groupBy`, `$sort` and `$having` refer to that alias:

```ts
const query: Uniquery = {
  filter: { openedAt: { $gte: from, $lt: to } }, // keep a range on the raw timestamp
  controls: {
    $select: [
      { $bucket: 'week', $field: 'openedAt', $tz: 'Europe/Berlin', $weekStart: 'sun', $as: 'week' },
      'status',
      { $fn: 'count', $field: '*', $as: 'n' },
    ],
    $groupBy: ['week', 'status'],
    $having: { week: { $gte: '2026-03-01' } },
    $sort: { week: 1 },
  },
}
// → rows like { week: '2026-03-22', status: 'open', n: 4 }
```

| Field | Values | Default |
|-------|--------|---------|
| `$bucket` | `'hour' \| 'day' \| 'week' \| 'month' \| 'quarter' \| 'year'` | — |
| `$field` | timestamp field (epoch ms) | — |
| `$tz` | IANA zone (`'Europe/Berlin'`, `'Asia/Kolkata'`). Old names that browsers report, such as `'Asia/Calcutta'`, work too | `'UTC'` |
| `$weekStart` | `'mon'` … `'sun'` — only with `$bucket: 'week'` | `'mon'` (ISO 8601) |
| `$as` | alias; required when `$field` contains `.` | `${unit}_${field}` |

**The value is a label, not a timestamp:** the local calendar date of the bucket's first day as `YYYY-MM-DD` — `'2026-03-22'` for a week starting Sunday 22 March, `'2026-03-01'` for March, `'2026-01-01'` for Q1 — and for `'hour'` the local date and hour as `YYYY-MM-DDTHH:00`. Labels are wall-clock times in the bucket's zone, computed only from instant → local time (so they are DST-safe); use `bucketStartInstant(label, tz)` for the instant a bucket starts — `new Date(label)` would read it in the runtime's zone. They sort chronologically as plain strings (so `$sort` and string comparisons in `$having` just work), and a week may start in the previous month or year (week(mon) of 2027-01-01 is `'2026-12-28'`). A null source, or an instant outside `[1970-01-02T00:00Z, 3000-01-01T00:00Z)`, gives a `null` label — those rows form one null group. `AggregateResult` types the label as `CalendarBucketLabel` (a string), `| null` when the source field is optional or nullable.

**Hour buckets** are labelled with the local date and wall-clock hour (`'2026-03-29T14:00'`). The hour is the hour on the clock in `$tz`, so in zones with a non-whole-hour offset it starts at :30 or :45 past a UTC hour (10:00 in `Asia/Kolkata` is 04:30Z). Around DST transitions the label follows the clock, the same rule as `'day'` (whose fall-back day lasts 25 hours):

- **Fall-back:** the repeated hour is one label. In `Europe/Berlin` on 2026-10-25, `'2026-10-25T02:00'` covers 00:00Z–02:00Z — both passes of 02:00–03:00 local.
- **Spring-forward:** the skipped hour has no label. In `Europe/Berlin` on 2026-03-29, `'2026-03-29T01:00'` is followed by `'2026-03-29T03:00'`. A shift of 30 minutes (`Australia/Lord_Howe`) leaves a half-hour bucket instead.

Validation that needs no schema lives here, so every consumer rejects the same inputs with the same wording. `resolveBuckets(controls)` returns `{ ok: true, buckets, exprs, rowOrder? }` or `{ ok: false, issues: [{ path, message, code? }] }` — it rejects unknown units, zones and week starts, a `$weekStart` on a non-week unit, a bucket outside a grouped query or missing from `$groupBy`, `$select` entries that are neither a field, an aggregate nor a bucket, and aggregates that fail `validateAggregateExpr`. Every computed alias must name its own column of the result, since a second value under the same name would overwrite the first: two aliases may not be equal (`count(*)` twice defaults to `count_star` twice), an alias may not equal a plain `$select` field, and `$groupBy` may not list an aggregate or expression alias (a bucket alias listed in `$groupBy` is that bucket, not a clash). A duplicate default alias asks you to name one with `$as`. These issues carry `code: 'AGG_ALIAS_COLLISION'` (`AggregateIssueCode`). Pass `{ isField: (name) => boolean }` to also reject a bucket or expression alias that equals any field of your schema (checked in addition to the fields selected in `$select`; aliases of aggregates over one field are not checked against `isField`, so one may name a field the result does not hold), `{ aggregate: true }` when the query is grouped by other means, and `{ fns: AGGREGATE_FNS }` (or your own list) to reject unknown aggregate functions. `checkTimeZone(tz)` validates a zone and returns its canonical spelling (an alias such as `'US/Eastern'` is rejected with a hint naming `'America/New_York'`). Which fields may be bucketed (for example only timestamp-typed ones) is up to the consumer.

`validateAggregateExpr(expr, { fns? })` checks one aggregate: its `$fn` is in `fns` (only when given — by default any name passes, so custom functions work), a known function other than `count` is not applied to `'*'`, a field list is used only by `countDistinct` (non-empty, distinct names, no `'*'`), and a `$where` is a filter object on an entry with a `$as`. It returns `{ ok: true }` or `{ ok: false, message }`.

`resolveBuckets` also validates the arithmetic entries and `first` / `last` (rules above): `exprs` lists the arithmetic entries as `{ alias, expr, names, level: 'row' | 'group', fn? }`, row-level first, then group-level in dependency order (a cycle is reported as `Expression cycle: a → b → a`); `rowOrder` is `[{ field, desc, nulls? }]` when `first` / `last` is used, with `nulls` taken from the query's `$nulls`. Pass `$rowOrder` (and `$nulls`) in the controls; a `$nulls` that is not an object, or an entry for a `$rowOrder` key that is not `'first'` / `'last'`, is reported under `$nulls` (entries for other keys are not checked). It reports an expression alias that collides with a field or another alias, an operand that is not an alias or `$groupBy` field, a bucket alias used as an operand, grouping by an expression alias, and a missing or superfluous `$rowOrder`. Whether an operand is numeric is the caller's rule. Issue paths are `$select`, `$groupBy`, `$rowOrder` or `$nulls`.

`groupByFields(controls)` maps `$groupBy` to source fields — a bucket alias becomes its `$field` — for access-control whitelists. `isAggregateExpr` / `isBucketExpr` / `isAggregateOfExpr` / `isSelectArithExpr` tell `$select` entries apart.

The date math is exported too, so clients produce exactly the labels servers return:

```ts
import { bucketLabel, bucketer, bucketSeries, nextBucketLabel, bucketStartInstant } from '@uniqu/core'

bucketLabel(Date.UTC(2026, 2, 29, 0, 30), 'day', 'Europe/Berlin') // '2026-03-29'
const weekOf = bucketer('week', 'Europe/Berlin', 'sun')            // resolve once, label many rows
rows.map((r) => weekOf(r.openedAt))
bucketStartInstant('2026-03-29', 'Europe/Berlin')                  // first instant of that local date (ms)
bucketLabel(Date.UTC(2026, 2, 29, 1, 30), 'hour', 'Europe/Berlin') // '2026-03-29T03:00'

// the full axis between two returned labels — fill the empty buckets of a chart
bucketSeries('2026-03-29T00:00', '2026-03-29T04:00', 'hour', { tz: 'Europe/Berlin' })
// ['2026-03-29T00:00', '2026-03-29T01:00', '2026-03-29T03:00', '2026-03-29T04:00'] — the DST gap is left out
nextBucketLabel('2026-01-31', 'month')                             // '2026-02-01' — one step
```

`bucketSeries(first, last, unit, { weekStart?, tz?, maxLength? })` lists every label from the bucket holding `first` through the one holding `last`; pass the query's unit, `$weekStart` and `$tz`. With `tz` it leaves out labels no instant has in that zone — the hour a spring-forward skips, or a skipped date such as `Pacific/Apia`'s 2011-12-30 — so the axis matches what the server can return. It throws a `RangeError` past `maxLength` labels (default 100 000). `nextBucketLabel(label, unit, { weekStart?, tz? })` is the single step (the third argument may also be just the week start, the older form); it is zone-free unless `tz` is given. `bucketStartInstant(label, tz)` accepts either label format and returns the first instant of that local day or hour; a repeated hour starts at its first pass, and a start that falls in a DST gap resolves to the transition instant.

#### Post-Aggregation Filter (`$having`)

`$having` filters groups after aggregation — the equivalent of SQL `HAVING`. It operates on aggregate result aliases and dimension fields:

```ts
const query: Uniquery = {
  filter: { status: 'active' },
  controls: {
    $select: [
      'currency',
      { $fn: 'sum', $field: 'amount', $as: 'total' },
    ],
    $groupBy: ['currency'],
    $having: { total: { $gt: 1000 } },
    $sort: { total: -1 },
  },
}
```

`$having` accepts a full `FilterExpr` — logical operators (`$and`, `$or`, `$not`) and all comparison operators are supported. It is untyped (`FilterExpr` without a generic) because its fields are aggregate aliases that don't exist on the entity type `T`.

Insights record **source fields**, never aliases: an alias used in `$having`, `$sort` or `$groupBy` is resolved to the field behind it. An expression aggregate records each operand field under its function (`sum(price*qty)` → `price` and `qty` get `'sum'`), `first` / `last` record the field under `'first'` / `'last'`, each `$rowOrder` key is recorded as `'$order'`, and an expression alias is not a field, so it is not recorded. Aggregate usage is recorded with bare function names (not `$`-prefixed), and a bucket with `'$bucket'`:

```ts
// insights for the query above:
// 'status'   => Set { '$eq' }
// 'currency' => Set { '$select', '$groupBy' }
// 'amount'   => Set { 'sum', '$having', '$order' }   // 'total' resolves to 'amount'

// insights for the calendar-bucket query above:
// 'openedAt' => Set { '$bucket', '$groupBy', '$having', '$order' }
// 'status'   => Set { '$select', '$groupBy' }
// '*'        => Set { 'count' }
```

Up to 0.1.8 an alias used in `$having` was recorded as if it were a field (`'total' => Set { '$having' }`).

A field list records each field under `countDistinct` (and an alias reference to it records each field). The fields of a `$where` condition are recorded with their comparison operators, exactly as `filter` fields are, so a filter gate covers them:

```ts
// { $fn: 'count', $field: '*', $as: 'estimated', $where: { status: 'ESTIMATED' } }
// '*'      => Set { 'count' }
// 'status' => Set { '$eq' }
```

#### Typed aggregate signatures

`AggregateControls<T>` admits any string as a `$groupBy` entry or `$sort` key, because a type cannot relate them to a sibling `$select` alias. A signature that infers the query restores the check. `ValidGroupBy<T, Q>` maps a `$groupBy` entry that is neither a field of `T` nor a bucket alias to `never`. `ValidAggSort<T, Q>` does the same for a `$sort` key that is neither a `$groupBy` key nor a `$select` field or alias, so the error points at the misspelled key. `ValidControls` rejects a misspelled control keyword (see [Type-Safe Controls](#type-safe-controls)). `AggregateResult<T, Select, GroupBy>` types the rows; pass the query's `$groupBy` as `GroupBy`:

```ts
declare function aggregate<const Q extends AggregateQuery<Ticket>>(
  q: Q & ValidGroupBy<Ticket, Q> & ValidAggSort<Ticket, Q> & ValidControls<AggregateControls<Ticket>, Q>,
): AggregateResult<Ticket, NonNullable<Q['controls']['$select']>, Q['controls']['$groupBy']>[]

aggregate({
  controls: {
    $groupBy: ['status'],
    $select: ['status', { $fn: 'count', $field: '*', $as: 'n' }],
    $sort: { n: -1 },   // ✅ an alias
    // $sort: { nn: -1 }, // type error at the key: Type 'number' is not assignable to type 'never'
  },
})
```

A plain field keeps its type. `count` and `countDistinct` are `number`. `min` / `max` / `first` / `last` keep the field's type, and so does `sum` over a field that is not a number: the sum of a decimal or a `long` held as a string has the field's type. `avg` over such an `ExactNumeric` field, a `long`'s too, is declared `DecimalText` (`string & ExactNumeric`): the mean of integers is no integer, so read it as a decimal, never as an integer (`BigInt(row.avgViews)` throws on `"2.5"`). The name documents this in the declared type and on hover; it does not prevent integer use, because `DecimalText` is the same structural type as any `string & ExactNumeric` field type and fits a branded long too. Over an optional or nullable field each of them is `| null`: a group whose values are all null or missing answers `null` (never `undefined`) on every adapter. Over a number field, `sum` / `avg` are `number`, and `number | null` when the field is optional or nullable: a group whose values are all null or missing sums to `null`. Over an untyped field they are `number`. Expressions are `number | null`. `ValidAggSort` checks single-level queries; the outer `$sort` of a two-level query is not checked by type.

**Ungrouped queries are nullable.** An empty `$groupBy` returns one row even when no row matches (an empty table, a filter that matches nothing). In that row `count` and `countDistinct` are `0` and every other aggregate is `null`, so with `GroupBy` empty (`[]`, `readonly []` or `never[]`), `sum` / `avg` / `min` / `max` / `first` / `last` are typed `| null`, even over a non-null field (`DecimalText | null` for the `avg` of a decimal). A grouped query adds no `null` of its own, because every group holds at least one row: an aggregate there is nullable only through its field (an optional or nullable field, as above) or a [condition](#aggregation-groupby--select) (`$where`). A `$groupBy` held in a variable (`string[]`) cannot be told from an empty one, so it is typed as grouped, and so are the rows when the third argument is omitted.

```ts
const [totals] = aggregate({
  filter: { projectId: 7 },
  controls: {
    $groupBy: [],
    $select: [{ $fn: 'sum', $field: 'estimate', $as: 'total' }, { $fn: 'count', $field: '*', $as: 'n' }],
  },
})
totals.total // number | null: null when no row matched
totals.n     // number: 0 when no row matched
```

#### Two-level aggregates (`$from`)

An aggregate over the result of another aggregate: "the average number of tickets per user per day", "how many users had more than three open tickets", "users by the month of their first ticket". `controls.$from` holds the **inner level**, a grouped aggregate over the table's rows. The root controls are the **outer level**: they aggregate the inner rows.

```ts
import type { NestedAggregateQuery } from '@uniqu/core'

const query: NestedAggregateQuery<Ticket> = {
  filter: { projectId: 7 },                                  // narrows the rows the inner level groups
  controls: {
    $from: {
      $groupBy: ['userId', 'day'],
      $select: [
        { $bucket: 'day', $field: 'createdAt', $as: 'day' },
        { $fn: 'count', $field: '*', $as: 'n' },
        { $fn: 'count', $field: '*', $as: 'open', $where: { status: 'open' } },
      ],
    },
    $groupBy: ['userId'],
    $select: [
      'userId',
      { $fn: 'avg', $field: 'n', $as: 'avgPerDay' },
      { $fn: 'count', $field: '*', $as: 'busyDays', $where: { open: { $gt: 3 } } },
    ],
    $sort: { avgPerDay: -1 },
    $limit: 10,
  },
}
// → rows like { userId: 'u1', avgPerDay: 2.5, busyDays: 1 }
```

- **Inner level (`$from`)**: `$groupBy` (required and non-empty), `$select` (aggregates, field lists, conditions, buckets, expressions), `$having`, `$rowOrder` / `$nulls` for `first` / `last`. Nothing else: no `$sort`, `$limit`, `$skip`, `$count`, `$with` or `$search`, and no `$from` (the depth is fixed at two). The query's `filter` (and `$search`) apply to the rows it groups. It reads the table like a standalone grouped query, so every check a grouped query passes applies to it.
- **Inner columns**: every inner `$groupBy` key (selected or not) plus every computed inner `$select` alias. These are the only names the outer level can read.
- **Outer level (root controls)**: `$groupBy`, `$select`, `$having`, `$rowOrder` / `$nulls`, `$sort`, `$skip`, `$limit`, `$count`. Every name it reads is an inner column: `$groupBy` entries, plain `$select` entries, aggregate `$field`s and field lists, expression operands, bucket sources, `$where` keys and `$rowOrder` keys. It may group by an inner alias (`$groupBy: ['n']`: users per daily count) and bucket an inner timestamp column (`{ $bucket: 'month', $field: 'firstAt' }` over an inner `min(createdAt):firstAt`). `count` over `'*'` counts inner rows. Without `$groupBy` (or with an empty one) the outer level returns one row over all inner rows. A plain outer `$select` entry must be an outer `$groupBy` key. `$having` and `$sort` name the outer result: outer `$groupBy` keys and outer `$select` aliases, all with distinct names.
- Field lists and `$where` work at both levels. At the outer level, `$where` keys and `$field` names are inner columns.
- `$from` is valid at the top level of a query only, never inside a `$with` relation.

> **Server contract.** A server MUST run `resolveNested` whenever `controls.$from !== undefined`, and MUST reject `$from` wherever it does not support it: on an engine without two-level aggregates, and inside every `$with` relation. An engine that ignores `$from` runs the root controls against the table.

`resolveNested(controls, opts?)` validates the shape without a schema and resolves both levels. It returns `{ ok: true, columns, inner, outer }` or `{ ok: false, issues }`. `columns` lists the inner columns as `{ name, kind: 'key' | 'bucket' | 'aggregate' | 'expr', numeric? }`. `inner` and `outer` are what `resolveBuckets` returns for each level (`buckets`, `exprs`, `rowOrder?`). The shape issues carry a machine-readable `code` (`NestedIssueCode`, plus `AGG_ALIAS_COLLISION` from the level checks):

| Code | When |
|------|------|
| `AGG_NESTED_CONTROL` | `$from` is not an object; a control other than those listed in `NESTED_STAGE_CONTROLS` sits inside it; the root has `$with`; a control has the wrong type (an object-form `$select`, a `$groupBy` that is not a list, a `$having` / `$sort` / `$rowOrder` / `$nulls` that is not an object at either level, a malformed `$having` filter); or a `$nulls` key is not ordered by (`$sort` / `$rowOrder` outside, `$rowOrder` inside `$from`) |
| `AGG_NESTED_DEPTH` | a `$from` inside `$from` |
| `AGG_NESTED_UNGROUPED` | the inner `$groupBy` is missing or empty |
| `AGG_NESTED_DUPLICATE_COLUMN` | two inner columns share a name: an alias equal to a `$groupBy` key, or two equal aliases (`count(*)` twice defaults to `count_star` twice). Likewise for the outer result columns |
| `AGG_NESTED_UNKNOWN_COLUMN` | the outer level reads a name that is not an inner column, a plain outer `$select` entry is not an outer `$groupBy` key, or its `$having` / `$sort` names something that is not an outer column. The message is the same whether or not the name is a table field, so it cannot be used to probe the schema |
| `AGG_NESTED_NOT_NUMERIC` | outer `sum` / `avg`, an expression operand or a bucket source is an inner column known not to hold numbers: a bucket label, or a key or a `sum` / `avg` / `min` / `max` / `first` / `last` column over a field that `isNumericField` rules out |
| `AGG_ALIAS_COLLISION` | (from the level checks of `resolveBuckets`, not a `NestedIssueCode`) an inner bucket or expression alias equal to a table field (`isField`), an outer one equal to an inner column, or a `$groupBy` entry that names an expression alias. Duplicate columns are `AGG_NESTED_DUPLICATE_COLUMN` |

The inner level's own issues (an unknown unit, a missing `$rowOrder`, …) keep their `resolveBuckets` messages under a `$from.` path (`$from.$select`). Outer issues use the plain control path. Options: `isField` (the table's fields, for inner alias collisions, as in `resolveBuckets`), `fns` (allowed functions at both levels), and `isNumericField(field)` so the numeric check also covers keys and `sum` / `avg` / `min` / `max` / `first` / `last` columns: such a column holds numbers exactly when its field does. Without `isNumericField` only counts and expressions (numbers) and bucket labels (not numbers) are known, and nothing else is refused as not numeric. Field capabilities and schema types stay the caller's rules, as for single-level queries: run the inner level's capability gate **before** `resolveNested`, and have `isNumericField` return `undefined` for a field the request may not see (a `true` / `false` answer shows in the issues and would reveal the field's type). `resolveNested` never throws on malformed controls; every problem is an issue.

`computeInsights` follows the levels and fails closed. For a query with `$from` at the top level, it reports the `filter`, the inner level's fields, and every root name that is not a computed alias of either level, with its usual operator. Inner `$groupBy` keys are table fields anyway, and an engine that ignored `$from` would read any other root name from the table. Inner and outer aliases are not reported. A gate that checks insights against the table is therefore safe even for a consumer that never calls `resolveNested`. A `$from` inside a `$with` relation (or a `$from` that is not an object) is not treated as a level: everything is reported, plus the marker `'$from' => { '$from' }`.

Types: `NestedAggregateQuery<T, D, M>` / `NestedAggregateControls<T, D, M>` (`$from: AggregateStage<T, D, M>`, outer names typed `string`), and `AggregateControls.$from?: never`, so a two-level query never matches a single-level signature. `StageRow<T, Stage>` is the inner row type (its `$groupBy` dimensions plus its `$select` entries) and `NestedAggregateResult<T, Q>` the outer row. An outer level without `$groupBy`, or with an empty one, is typed as [ungrouped](#typed-aggregate-signatures) (an inner `$having` can leave no inner row). `ValidNested<T, Q>` is the `ValidGroupBy` of a two-level query: it rejects an empty inner `$groupBy` (the inner level is always grouped) and an inner `$groupBy` entry that is neither a dimension nor an inner bucket alias, outer names that are not inner columns (including `$where` keys and field lists), and `sum` / `avg` / expression operands over non-numeric inner columns:

```ts
declare function aggregate<const Q extends NestedAggregateQuery<Ticket>>(
  q: Q & ValidNested<Ticket, Q> & ValidControls<NestedAggregateControls<Ticket>, Q>,
): NestedAggregateResult<Ticket, Q>[]
```

An inner `sum` / `avg` of a decimal or a `long` (held as a string) is a string column: an outer `sum` / `avg` / expression over it is a compile error, and `resolveNested` refuses it at run time too when `isNumericField` rules the field out (`AGG_NESTED_NOT_NUMERIC`). `min` / `max` / `count` over such a column are fine; compute an exact total in a one-level query.

## Type-Safe Filters

`FilterExpr<T>` accepts a generic entity type for compile-time field and value checking:

```ts
interface User {
  name: string
  age: number
  active: boolean
}

const filter: FilterExpr<User> = {
  name: 'John',              // string — ok
  age: { $gte: 18 },         // number — ok
  active: true,              // boolean — ok
  // age: { $gte: 'old' },   // type error: string not assignable to number
  // foo: 'bar',             // type error: 'foo' is not a key of User
}
```

When typed, only keys of `T` are allowed — no arbitrary string keys. Without a generic argument, `FilterExpr` accepts any string keys with any values (untyped mode).

An array field (`E[]` / `readonly E[]`, nullable or optional ones included) is typed by its element `E`, following the [array-field rule](#array-fields): operators take an `E` (`$in` / `$nin` an `E[]`) under `E`'s range and `$regex` rules, and `$size` a number. `$size` is a type error on a scalar or tuple field. A fixed-length tuple (`[number, number]`) is compared as a whole value through `$eq` / `$in` (a bare list is never a filter value), without `$size`:

```ts
interface Post {
  tags: string[]
  scores: number[] | null
}

const filter: FilterExpr<Post> = {
  tags: { $in: ['news', 'tech'], $size: 2 },  // elements, and the length
  scores: { $gt: 4 },                         // number elements
  // tags: ['news'],                          // type error: compare an element, not the array
  // scores: { $regex: '4' },                 // type error: number elements have no $regex
}
```

A second generic, `Nav`, types [relational predicates](#relational-predicates-some--none). Each `Nav` key accepts `{ $some?, $none? }` whose operand is typed by the target's `__ownProps` (fields) and `__navProps` (nested predicates). Array targets (to-many) use their element type:

```ts
type TicketNav = { team: { __ownProps: { id: string; name: string }; __navProps: {} } }
type Ticket = { __ownProps: { key: string; status: string }; __navProps: TicketNav }
type IssueNav = { ticket: Ticket }

const filter: FilterExpr<{ id: number; title: string }, IssueNav> = {
  title: 'Crash on save',
  ticket: { $some: { status: 'open', team: { $none: { name: 'Ops' } } } },
  // ticket: { $some: { nope: 1 } },  // type error: 'nope' is not a Ticket field
  // title: { $some: {} },            // type error: title is not a navigation field
}
```

`Uniquery<T, Nav>` passes `Nav` to its filter, and typed `$with` entries pass the target's navigation props to theirs. `Nav` defaults to `{}`; a wide `Record<string, unknown>` contributes nothing, so untyped filters are unchanged.

### Type-Safe Controls

`UniqueryControls<T>` constrains `$select` and `$sort` field names when a type parameter is provided:

```ts
const query: Uniquery<User> = {
  filter: { name: 'John' },
  controls: {
    $select: ['name', 'email'],     // ✅ autocomplete, catches typos
    $sort: { name: 1 },             // ✅ only known fields
    // $select: ['foo'],            // type error: 'foo' is not keyof User
    // $sortt: { name: 1 },         // type error: '$sortt' is not a control
  },
}
```

Typed controls (`UniqueryControls<T>`, `AggregateControls<T>`, `NestedAggregateControls<T>` for a typed `T`) are closed to the known keywords, so a misspelled one fails to compile. Untyped controls (no `T`, a `Record<string, unknown>`, a `T` without keys, or `any`) pass any other `$`-keyword through, as the URL parser produces them. A consumer with keywords of its own declares them in its controls type: `UniqueryControls<User> & { $search?: string }`.

A type argument inferred from a literal is not checked for unknown keys. A lone misspelled keyword (`{ $sortt: … }`) still fails in a generic signature, in a typed `$with` entry too, because it shares no key with the typed controls; next to a known one (`{ $limit: 10, $sortt: … }`) it satisfies the closed constraint. `ValidControls<C, Q>` maps each control of `Q` that the controls type `C` does not declare to `never`; intersect it with the inferred query (`C` may be a union: `AggregateControls<T> | NestedAggregateControls<T>`). The controls of each `$with` entry are checked the same way, at every level the query nests, against the controls `C` declares for that relation. A `$with` list held in a variable is checked too when its entries keep their literal `name` (`name: 'team' as const`), but the error then lands on `$with`, not on the misspelled key. Controls whose keys are not literal (a `Record<string, unknown>`) pass unchecked at any level, and so do the controls of an entry whose relation `C` does not declare (a `C` without a `$with` list, such as `any` or a `Record<string, unknown>`):

```ts
declare function find<const Q extends Uniquery<User>>(q: Q & ValidControls<UniqueryControls<User>, Q>): User[]

find({ controls: { $limit: 10, $sortt: { name: 1 } } }) // type error at '$sortt': not assignable to 'never'

// a relation's own controls are checked too (TicketNav from Type-Safe Filters)
declare function findTickets<const Q extends Uniquery<{ key: string }, TicketNav>>(
  q: Q & ValidControls<UniqueryControls<{ key: string }, TicketNav>, Q>,
): void

findTickets({ controls: { $with: [{ name: 'team', controls: { $limit: 1, $sortt: { name: 1 } } }] } }) // type error at '$sortt'
```

The three controls types are type aliases, not interfaces. An `interface X<T> extends UniqueryControls<T>` with a generic `T` fails to compile (TS2312); with a concrete `T` (`interface SearchControls extends UniqueryControls<User> { $search?: string }`) it is fine. Generic code that reads a pass-through keyword on a `Uniquery<T>` casts the controls to untyped ones: `(q.controls as UniqueryControls | undefined)?.$search`.

## Tree Walker

`walkFilter` traverses a filter tree and calls a visitor at each node. The generic return type `R` is controlled by the visitor — `string` for SQL rendering, `boolean` for validation, `void` for side-effect traversals:

```ts
import { walkFilter, type FilterVisitor } from '@uniqu/core'

// Example: render to a SQL WHERE clause
const sqlVisitor: FilterVisitor<string> = {
  comparison(field, op, value) {
    const ops: Record<string, string> = {
      $eq: '=', $ne: '!=', $gt: '>', $gte: '>=', $lt: '<', $lte: '<=',
    }
    if (ops[op]) return `${field} ${ops[op]} ${JSON.stringify(value)}`
    if (op === '$in') return `${field} IN (${(value as unknown[]).map(v => JSON.stringify(v)).join(', ')})`
    if (op === '$regex') return `${field} ~ ${value}`
    if (op === '$exists') return value ? `${field} IS NOT NULL` : `${field} IS NULL`
    return `${field} ${op} ${JSON.stringify(value)}`
  },
  and: (children) => children.join(' AND '),
  or: (children) => `(${children.join(' OR ')})`,
  not: (child) => `NOT (${child})`,
}

const where = walkFilter(query.filter, sqlVisitor)
// "age >= 18 AND age <= 30 AND status != \"DELETED\" AND role IN (\"Admin\", \"Editor\")"
```

### Visitor Interface

```ts
interface FilterVisitor<R> {
  /** Called for each field comparison (bare values normalized to $eq). */
  comparison(field: string, op: ComparisonOp, value: Primitive | Primitive[]): R

  /** Combine children with AND logic. */
  and(children: R[]): R

  /** Combine children with OR logic. */
  or(children: R[]): R

  /** Negate a child expression. */
  not(child: R): R

  /** Relational predicate `{ field: { $some | $none: operand } }` (optional). */
  relation?(field: string, op: RelationOp, operand: FilterExpr): R
}
```

`relation` receives the operand **unwalked**: it is a filter on another entity, so the visitor decides what to do with it — render a subquery, walk it with a visitor bound to the related table, prefix insights, and so on. A visitor without `relation` makes `walkFilter` throw `Relational predicate "$some" on "<field>" is not supported by this filter visitor` when a filter contains a predicate; filters without predicates never reach it.

### Walker Behavior

- Every member of a node is ANDed, in key order — comparison fields and logical keys alike. A field with several operators (`{ age: { $gte: 18, $lte: 30 } }`) contributes one `comparison` call per operator
- Bare primitive values (`{ name: 'John' }`) are normalized to `comparison(field, '$eq', value)` calls
- A single-member node returns its result unwrapped: `and()` is not called for `{ a: 1 }` or a lone `{ $or: [...] }`, but it is called with one child for `{ $and: [x] }`
- `$and` / `$or` recurse into their children and call `and(...)` / `or(...)`; `$not` recurses into its single child and calls `not(...)`
- Children are visited before their parent (depth-first, post-order)
- A logical key whose value is `undefined` is skipped
- An empty node calls `and([])`
- A `$some` / `$none` operator on a field calls `relation(field, op, operand)` once per operator; the walker does not descend into `operand`

## Lazy Insights

`computeInsights` walks an already-built query to produce a map of field names to the set of operators used on each field. This is the lazy counterpart to the eager insights computed during URL parsing:

```ts
import { computeInsights } from '@uniqu/core'

const insights = computeInsights(query.filter, query.controls)
// Map {
//   'age'       => Set { '$gte', '$lte' },
//   'status'    => Set { '$ne' },
//   'role'      => Set { '$in' },
//   'createdAt' => Set { '$order' },
//   'name'      => Set { '$select' },
//   'email'     => Set { '$select' },
//   'posts'     => Set { '$with' },
// }
```

Relation names from `$with` are captured with the `$with` insight operator. Nested `$with` insights bubble up to the parent with dot-notation prefixed field names, and each relation also carries its own scoped `insights`:

```ts
const controls: UniqueryControls = {
  $with: [
    {
      name: 'tasks',
      filter: {},
      controls: {
        $with: [
          { name: 'comments', filter: { body: { $regex: 'Great' } }, controls: {} },
        ],
      },
    },
  ],
}

const insights = computeInsights({}, controls)
// Map {
//   'tasks'               => Set { '$with' },
//   'tasks.comments'      => Set { '$with' },
//   'tasks.comments.body' => Set { '$regex' },
// }

// Each relation also has its own scoped insights:
// tasks.insights        => Map { 'comments' => Set { '$with' }, 'comments.body' => Set { '$regex' } }
// comments.insights     => Map { 'body' => Set { '$regex' } }
```

Relational predicates are captured the same way: the navigation field with its operator, and the operand's fields with the navigation-field prefix:

```ts
computeInsights({ ticket: { $some: { status: 'open', team: { $none: { name: 'x' } } } } })
// Map {
//   'ticket'           => Set { '$some' },
//   'ticket.status'    => Set { '$eq' },
//   'ticket.team'      => Set { '$none' },
//   'ticket.team.name' => Set { '$eq' },
// }
```

Use cases: field whitelisting, operator auditing, index planning, relation validation.

`computeInsights` never throws. A part of the query it cannot read is reported under the control's own name, with that name as the operator: `'$where' => { '$where' }` for a `$where` that is not a filter object, and likewise `$filter`, `$having`, `$select`, `$groupBy`, `$sort`, `$rowOrder`, `$with` and `$from`. A field name never starts with `$`, so a gate that checks insight keys against the table's fields rejects such a query. A string `$groupBy` is reported as one field.

### `getInsights`

`getInsights` returns pre-computed insights when present on the query, or computes them lazily:

```ts
import { getInsights } from '@uniqu/core'

const insights = getInsights(query)
// Uses query.insights if present (e.g. from parseUrl), otherwise calls computeInsights
```

## API Reference

### Types

| Export | Description |
|--------|-------------|
| `Primitive` | `string \| number \| boolean \| null \| RegExp \| Date` |
| `ComparisonOp` | Union of all `$`-prefixed operator names |
| `FieldOpsFor<V>` | Per-field typed operator map; an array field (not a fixed-length tuple) is typed by its element and takes `$size` |
| `FieldOps` | Untyped operator map (`FieldOpsFor<Primitive \| Primitive[]>`) |
| `FieldValue` | `Primitive \| FieldOps` |
| `FilterExpr<T, Nav>` | `ComparisonNode<T, Nav> \| LogicalNode<T, Nav>` |
| `ComparisonNode<T, Nav>` | Leaf node — keys constrained to `keyof T` when typed; typed `Nav` keys accept a `RelationPredicate` |
| `RelationOp` | `'$some' \| '$none'` |
| `RelationPredicate<E>` | `{ $some?, $none? }` — operands typed by `E`'s `__ownProps` / `__navProps` |
| `OwnOf<E>` / `NavOf<E>` | `E['__ownProps']` / `E['__navProps']`, or untyped / `{}` |
| `LogicalNode<T, Nav>` | `{ $and: ... } \| { $or: ... } \| { $not: ... }` — at most one logical key per object at the type level (the others are `never`); comparison fields may sit alongside it, and the runtime ANDs several logical keys |
| `AggregateFn` | `'sum' \| 'count' \| 'countDistinct' \| 'avg' \| 'min' \| 'max' \| 'first' \| 'last'` |
| `ArithExpr<N>` | Number literal, name, or `{ $op, $args }` node (`+ - * /`, unary `-`, `coalesce`) |
| `AggregateOfExpr` | `{ $fn: 'sum' \| 'avg' \| 'min' \| 'max', $expr, $as }`: aggregate over a per-row expression |
| `SelectArithExpr` | `{ $expr, $as }`: group-level arithmetic over aliases / `$groupBy` fields |
| `NumericKeys<T>` | Keys of `T` whose value is a number (optionally null / undefined) |
| `ExactNumeric` | Type-only marker of a string that holds an exact number (`type decimal = string & ExactNumeric`): typed `sum` / `avg` accept it like a number |
| `DecimalText` | `string & ExactNumeric`: exact decimal text, the declared row type of an `avg` over an `ExactNumeric` field (a `long` included); structurally the same as such a field type, so it documents rather than restricts |
| `AggregateExpr<Fn, Field, Alias, Where>` | `{ $fn, $field, $as?, $where? }` — aggregate function call in `$select`; `$field` is a field, `'*'`, or (for `countDistinct`) a list of fields. Generic params preserve literal types for result inference |
| `SelectExpr<T>` | `((keyof T & string) \| AggregateExpr)[] \| Record<keyof T & string, 0 \| 1>` |
| `UniqueryControls<T>` | Pagination, sorting, projection, grouping, `$having` — when typed, `$select`/`$sort`/`$nulls`/`$groupBy` constrained to `keyof T` and closed to the known keywords; when untyped, any `$`-keyword passes through |
| `NullsPlacement` | `'first' \| 'last'` — a `$nulls` entry |
| `Uniquery<T>` | `{ name?, filter, controls, insights? }` — root query (no name) or nested relation (with name) |
| `TypedWithRelation<Nav>` | Typed `$with` entry — `keyof Nav & string` or object with filter/controls typed by the target (optional / nullable nav props unwrapped) |
| `WithRelation` | Untyped `$with` relation with `{ name: string, filter?, controls?, insights? }` |
| `AggregateSelectExpr<D, M, W, N, S>` | Aggregate allowed in a typed `$select` — `count` over a measure or `'*'`, `countDistinct` over dimensions or measures (one or a list), the rest over a measure; `W` types `$where`; `N` (default `M`) names the operands of a row-level expression; `S` (default `M`) the fields of `sum` / `avg` |
| `AggregateControls<T, D, M>` | Typed aggregate controls — `$groupBy` required, `$with` and `$from` forbidden, closed to the known keywords when typed, `$select` constrained to dimensions, `AggregateSelectExpr<D, M, FilterExpr<T>, N, S>` with the number measures as `N` (none for a typed table without a number field), the number and `ExactNumeric` measures as `S`, and buckets |
| `AggregateStage<T, D, M>` | The inner level of a two-level aggregate (`$from`): `$groupBy`, `$select`, `$having`, `$rowOrder`, `$nulls` |
| `NestedAggregateControls<T, D, M>` / `NestedAggregateQuery<T, D, M>` | Two-level aggregate: `$from` plus the outer controls over inner columns |
| `StageRow<T, Stage>` / `NestedAggregateResult<T, Q>` | Inner row type / outer result row type of a two-level aggregate |
| `ValidGroupBy<T, Q>` | Signature check for single-level aggregates: each `$groupBy` entry is a field of `T` or a bucket alias |
| `ValidAggSort<T, Q>` | Signature check for single-level aggregates: each `$sort` key is a `$groupBy` key or a `$select` field or alias |
| `ValidNested<T, Q>` | Signature check for two-level aggregates: inner `$groupBy` (non-empty, dimensions and bucket aliases), outer names against inner columns, numeric operands |
| `ValidControls<C, Q>` | Signature check for generic signatures: each control of `Q` is a keyword of the controls type `C`, the controls of `$with` entries included at every level |
| `AggregateQuery<T, D, M>` | Typed aggregate query — `{ filter?, controls, insights? }` with dimension/measure constraints |
| `AggregateResult<T, Select, GroupBy?>` | Infer result row type from `$select` — dimensions preserve original types, aggregates → `number` (min/max/first/last preserve the field type, and so does sum over a field that is not a number, such as a decimal or `long` string; avg over one is `DecimalText`; sum/avg over an optional or nullable number field → `number \| null`), expressions → `number \| null`. Aggregates but `count` / `countDistinct` are `\| null` when `GroupBy` (the query's `$groupBy`) is empty or the entry has a `$where`; without `GroupBy` the rows are typed as grouped |
| `ResolveAlias<A>` | Resolve the output alias of an `AggregateExpr` — uses `$as` if provided, otherwise `{fn}_{field}` (a field list joined with `_`) |
| `InsightOp` | `ComparisonOp \| RelationOp \| '$select' \| '$order' \| '$with' \| '$groupBy' \| '$having' \| AggregateFn \| string` (plus the unreadable-control markers, see [Lazy Insights](#lazy-insights)) |
| `UniqueryInsights` | `Map<string, Set<InsightOp>>` |

### Functions

| Export | Signature | Description |
|--------|-----------|-------------|
| `walkFilter` | `<R>(expr: FilterExpr, visitor: FilterVisitor<R>) => R` | Traverse filter tree with visitor callbacks |
| `computeInsights` | `(filter: FilterExpr, controls?: UniqueryControls) => UniqueryInsights` | Lazily compute field/operator usage map |
| `getInsights` | `(query: Uniquery) => UniqueryInsights` | Return pre-computed or lazily computed insights |
| `isPrimitive` | `(x: unknown) => x is Primitive` | Type guard for primitive values |
| `RELATION_OPS` | `readonly RelationOp[]` | `['$some', '$none']` (frozen) |
| `isRelationOp` | `(op: string) => op is RelationOp` | True for `$some` / `$none` |
| `isRelationPredicate` | `(value: unknown) => value is RelationPredicate` | True for a well-formed predicate: a non-empty plain object whose keys are all relation operators and whose operands are all plain objects (`{ $some: undefined }` and mixed maps are not) |
| `hasRelationOp` | `(value: unknown) => boolean` | True for an operator map carrying any `$some` / `$none` key, malformed or mixed. Like `walkFilter`, it treats a primitive, `RegExp`, `Date` or class instance as a value, never an operator map. `walkFilter` dispatches every such key to `relation`, so a gate should reject values where `hasRelationOp` holds but `isRelationPredicate` does not |
| `AGGREGATE_FNS` | `readonly AggregateFn[]` | The known aggregate function names |
| `isAggregateFn` | `(name: unknown) => name is AggregateFn` | True for a known aggregate function name |
| `NULLS_PLACEMENTS` / `isNullsPlacement` | `readonly NullsPlacement[]` / `(v: unknown) => v is NullsPlacement` | `['first', 'last']` and its guard, for validating `$nulls` entries |
| `ROW_ORDER_FNS` / `EXPR_AGGREGATE_FNS` | `readonly AggregateFn[]` | `['first', 'last']` (need `$rowOrder`) / `['sum', 'avg', 'min', 'max']` (accept `$expr`) |
| `parseArith` / `formatArith` | `(text) => ArithExpr` / `(expr, { encodePlus? }) => string` | The single arithmetic grammar, text ⇄ JSON |
| `arithAdd` / `arithMul` | `(...terms: ArithExpr[]) => ArithExpr` | `a+b+c+…` / `a*b*c*…` folded left as `parseArith` does; `RangeError` past `ARITH_MAX_DEPTH` |
| `arithNames` / `arithNullable` / `validateArith` | see [Arithmetic expressions](#arithmetic-expressions-arithexpr) | Names, nullability and schema-free validation (limits `ARITH_MAX_NODES` 64, `ARITH_MAX_DEPTH` 16) |
| `isAggregateOfExpr` / `isSelectArithExpr` | `(v: unknown) => v is …` | Type guards for the expression `$select` entries |
| `STAR_AGGREGATE_FNS` | `readonly AggregateFn[]` | Known functions that accept `'*'` as `$field` (`count`) |
| `validateAggregateExpr` | `(expr: AggregateExpr, opts?: { fns?: readonly string[] }) => AggregateExprCheck` | Schema-free aggregate check — `$fn` allow-list (when `fns` given), the `'*'` rule, the field-list rule and the `$where` rule; returns `{ ok: true }` or `{ ok: false, message }` |
| `resolveNested` | `(controls, opts?: ResolveNestedOptions) => NestedResolution` | Schema-free validation and resolution of a two-level aggregate (`$from`); issues carry a `NestedIssueCode` — see [Two-level aggregates](#two-level-aggregates-from) |
| `NESTED_STAGE_CONTROLS` | `readonly string[]` | The controls a `$from` holds: `$groupBy`, `$select`, `$having`, `$rowOrder`, `$nulls` |

## License

[MIT](../../LICENSE)
