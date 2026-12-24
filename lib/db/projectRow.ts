import { getTableColumns } from 'drizzle-orm';
import { projects, type Project } from '@/lib/db/schema';

/**
 * A project's row without its kept versions. They run to about two megabytes and only the versions
 * route reads them (`GET /api/projects/[id]/versions`), so a save, a page and the generation job
 * read the row by these columns: every autosave used to bring the versions along.
 */
export type ProjectRow = Omit<Project, 'versions'>;

const { versions: _versions, ...columns } = getTableColumns(projects);
export const projectColumns = columns;
