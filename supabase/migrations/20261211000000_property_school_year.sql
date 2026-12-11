-- A listing can name the academic year it is leasing for, so a student
-- browsing in December can tell "available August" for *this* coming year
-- from the same date a year out.
--
-- Stored as the START year only (2027 = the 2027–2028 school year). The label
-- is derived in one place, src/lib/schoolYear.ts, so the two halves can never
-- drift apart the way a free-text "2027-2028" would. NULL = the landlord has
-- not said, and no pill renders.
alter table public.properties
  add column if not exists school_year_start smallint;

alter table public.properties
  drop constraint if exists properties_school_year_start_range;

alter table public.properties
  add constraint properties_school_year_start_range
  check (school_year_start is null or school_year_start between 2000 and 2100);

comment on column public.properties.school_year_start is
  'Academic year this listing is leasing for, as the starting calendar year: 2027 = 2027-2028. NULL = unspecified. Label derived by src/lib/schoolYear.ts.';

-- No grant needed: `properties` already carries its grants, and a new column
-- inherits the table's privileges.
