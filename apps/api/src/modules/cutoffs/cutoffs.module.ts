import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CutoffService } from './cutoff.service';
import { CutoffPdfGeneratorService } from './cutoff-pdf-generator.service';
import { CutoffFileParserService } from './cutoff-file-parser.service';
import { CutoffController, GenericCutoffController, AdminCutoffController } from './cutoff.controller';
import { Exam, ExamSchema } from './models/exam.model';
import { Cutoff, CutoffConflict, CutoffConflictSchema, CutoffImportLog, CutoffImportLogSchema, CutoffSchema } from './models/cutoff.model';
import { CollegesModule } from '../colleges/colleges.module';
import { StudentReportsModule } from '../student-reports/student-reports.module';
import {
  CutoffMappingAlias, CutoffMappingAliasSchema, CutoffPdfImport, CutoffPdfImportRow, CutoffPdfImportRowSchema, CutoffPdfImportSchema,
} from './pdf-import/cutoff-pdf-import.model';
import { CutoffPdfImportService } from './pdf-import/cutoff-pdf-import.service';
import { CutoffPdfImportController } from './pdf-import/cutoff-pdf-import.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Exam.name, schema: ExamSchema },
      { name: Cutoff.name, schema: CutoffSchema },
      { name: CutoffConflict.name, schema: CutoffConflictSchema },
      { name: CutoffImportLog.name, schema: CutoffImportLogSchema },
      { name: CutoffPdfImport.name, schema: CutoffPdfImportSchema },
      { name: CutoffPdfImportRow.name, schema: CutoffPdfImportRowSchema },
      { name: CutoffMappingAlias.name, schema: CutoffMappingAliasSchema },
    ]),
    CollegesModule,
    StudentReportsModule,
  ],
  // CutoffPdfImportController is listed before AdminCutoffController so its
  // literal "pdf-imports" routes are not captured by "admin/cutoffs/:id".
  controllers: [CutoffController, GenericCutoffController, CutoffPdfImportController, AdminCutoffController],
  providers: [CutoffService, CutoffPdfGeneratorService, CutoffFileParserService, CutoffPdfImportService],
  exports: [CutoffService, CutoffPdfGeneratorService],
})
export class CutoffsModule {}
