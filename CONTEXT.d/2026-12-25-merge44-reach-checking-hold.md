## 2026-12-25: a card could stay on Checking for good

The check of the merged beta.44 work found the one red case of its CI run to fit
a fault in the app that dates from 2.1.3-beta.42, not one in the test. What main
tells the window of a waiting machine (`remote-helper/reach-push.ts`) read the
clock twice for one working-out: once for the view, once for the timer that ends
the one-second Checking hold. A timer can fire a millisecond before its time by
that clock. When the clock moved on between the two readings, the view still said
Checking and no timer was set, so it stayed until some other event came.

The view and its timer now work from one reading. A test whose timers fire a
millisecond early was red first: it proves the fault and its mend. That this was
what the CI run hit is read from its logs, not seen. The fault is rare, so one
green run of the same case does not prove what the red run hit.

A later check found that a clock set back during a hold kept the word for as long
as the step was. A hold with more than its own second to run is now over.
