# Next Block 2026–27 planner import

This is a record of the baseline import. Check the [live schedule](https://nextblock.fyi/) for changes published since import.

Next Block's built-in 2026–27 schedule was transcribed from the 44 planner pages in the operator-supplied `schedule.zip`. The images stay outside the application and are not served or copied into the repository.

The import includes:

- the September 8, 2026 through June 8, 2027 school-year boundary;
- the Day 1 anchor on September 14 and the Day 1 reset on January 20;
- regular Monday–Friday bell schedules and the two grade lunch groups;
- printed closures, breaks, exam periods, early dismissals, assemblies, and adjusted schedules, including the October 30 Arts Assembly and the November 2 and 9 advisory schedules;
- 53 dated notices covering academic checkpoints, performances, dances, testing, athletics, AP exams, graduation, finals, and the last day.

The source transcription lives in `server/planner-2026-27.mjs`. `seedPlannerCalendar` validates every special schedule before publishing it and records the versioned import marker. Re-running the same import version will not duplicate announcements or overwrite later administrator changes.

Grades 9–10 use the later lunch group. Grades 11–12 use the earlier lunch group. Users can still override their lunch group in personal settings.
