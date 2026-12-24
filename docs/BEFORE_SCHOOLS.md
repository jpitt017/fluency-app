# Before schools use the app

The pilot has one teacher team and one group of learners. Deal with everything on
this list **before a school, or any second group of teachers, gets access**.

- [ ] **Link teachers to their own learners.** Today every teacher can see every
  learner: `is_teacher()` is the only check, and there is no link between a
  teacher and a learner. This covers the roster (`teacher_get_roster()`), the
  numbers for extra words, review time and extra minutes
  (`teacher_get_extra_practice()`, migration 0109), and learners' speaking,
  writing and feedback. Add a teacher–learner link, then limit each of these to
  the teacher's own learners in the database (functions and RLS), not only on
  the page. Test that a teacher from another school sees nothing.

See also [`BEFORE_WEEKS_5_PLUS.md`](BEFORE_WEEKS_5_PLUS.md).
