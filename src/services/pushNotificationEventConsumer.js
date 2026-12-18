import { registerEventConsumer } from './eventConsumerRegistry.js';

import {
  sendPushNotification,
} from './pushNotifications.js';

registerEventConsumer(
  'push_notifications',
  async (event, context) => {
    return sendPushNotification(event, context);
  },
);
