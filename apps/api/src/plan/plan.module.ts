import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ClinicalModule } from '../clinical/clinical.module.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { FakeProvider, PAYMENT_PROVIDER, StripeProvider, type PaymentProvider } from './payments.js';
import { PlanController } from './plan.controller.js';
import { PlanService } from './plan.service.js';

@Module({
  imports: [AuthModule, ClinicalModule],
  controllers: [PlanController],
  providers: [
    PlanService,
    {
      provide: PAYMENT_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: ({ payments }: AppConfig): PaymentProvider | null => {
        if (payments.provider === 'stripe' && payments.stripeSecretKey && payments.stripeWebhookSecret) {
          return new StripeProvider(payments.stripeSecretKey, payments.stripeWebhookSecret);
        }
        if (payments.provider === 'fake') return new FakeProvider();
        return null;
      },
    },
  ],
})
export class PlanModule {}
