import { QualityReportSchema, type QualityReport } from '@lupin/shared-contracts';

/**
 * The report as JSON, parsed by its own contract on the way out.
 *
 * The parse is not ceremony: it is the check that the document written here is the document
 * clients were told to expect. A field added to the model without the schema, or a `value`
 * that is neither a number, a string nor `null`, fails here rather than at a consumer.
 */
export function renderQualityReportJson(report: QualityReport): string {
  return JSON.stringify(QualityReportSchema.parse(report), null, 2);
}
