import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AiConversation, AiConversationSchema } from './models/ai-conversation.model';
import { AiConversationAttachment, AiConversationAttachmentSchema } from './models/ai-conversation-attachment.model';
import { AiUsageLog, AiUsageLogSchema } from './models/ai-usage-log.model';
import { AiFeedback, AiFeedbackSchema } from './models/ai-feedback.model';
import { UserAiMemory, UserAiMemorySchema } from './models/user-ai-memory.model';
import { AuditLog, AuditLogSchema } from '../colleges/models/audit-log.model';
import { CounsellorController } from './controllers/counsellor.controller';
import { AdminCounsellorController } from './controllers/admin-counsellor.controller';
import { CounsellorAttachmentController } from './controllers/counsellor-attachment.controller';
import { CounsellorService } from './services/counsellor.service';
import { ContextAggregatorService } from './services/context-aggregator.service';
import { ConversationMemoryService } from './services/conversation-memory.service';
import { CounsellorAttachmentService } from './services/counsellor-attachment.service';
import { AttachmentTextExtractorService } from './services/attachment-text-extractor.service';
import { CounsellorToolsService } from './services/counsellor-tools.service';
import { CounsellorProfileService } from './services/counsellor-profile.service';
import { AiClientModule } from '../../common/ai-client/ai-client.module';
import { UsersModule } from '../users/users.module';
import { CollegesModule } from '../colleges/colleges.module';
import { CutoffsModule } from '../cutoffs/cutoffs.module';
import { PredictionsModule } from '../predictions/predictions.module';
import { ScholarshipsModule } from '../scholarships/scholarships.module';
import { FinancialPlanningModule } from '../financial-planning/financial-planning.module';
import { RoadmapModule } from '../roadmap/roadmap.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StudentReportsModule } from '../student-reports/student-reports.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AiConversation.name, schema: AiConversationSchema },
      { name: AiConversationAttachment.name, schema: AiConversationAttachmentSchema },
      { name: AiUsageLog.name, schema: AiUsageLogSchema },
      { name: AiFeedback.name, schema: AiFeedbackSchema },
      { name: UserAiMemory.name, schema: UserAiMemorySchema },
      { name: AuditLog.name, schema: AuditLogSchema },
    ]),
    AiClientModule,
    UsersModule,
    CollegesModule,
    CutoffsModule,
    PredictionsModule,
    ScholarshipsModule,
    FinancialPlanningModule,
    RoadmapModule,
    NotificationsModule,
    StudentReportsModule,
  ],
  controllers: [CounsellorController, CounsellorAttachmentController, AdminCounsellorController],
  providers: [
    CounsellorService, ContextAggregatorService, ConversationMemoryService,
    CounsellorAttachmentService, AttachmentTextExtractorService,
    CounsellorToolsService, CounsellorProfileService,
  ],
  exports: [CounsellorService, ConversationMemoryService],
})
export class CounsellorModule {}
