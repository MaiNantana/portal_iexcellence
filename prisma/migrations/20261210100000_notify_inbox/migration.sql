-- CreateTable
CREATE TABLE `notify_groups` (
    `id` VARCHAR(191) NOT NULL,
    `orgId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `logic` VARCHAR(3) NOT NULL DEFAULT 'or',
    `rules` JSON NOT NULL,
    `userIds` JSON NOT NULL,
    `events` JSON NOT NULL,
    `manualSend` BOOLEAN NOT NULL DEFAULT true,
    `createdByEmail` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `notify_groups_orgId_idx`(`orgId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notify_messages` (
    `id` VARCHAR(191) NOT NULL,
    `orgId` VARCHAR(191) NOT NULL,
    `groupId` VARCHAR(191) NULL,
    `userId` VARCHAR(191) NULL,
    `source` VARCHAR(16) NOT NULL,
    `event` VARCHAR(40) NULL,
    `text` TEXT NOT NULL,
    `url` TEXT NULL,
    `byUserId` VARCHAR(191) NULL,
    `byName` VARCHAR(191) NULL,
    `recipientCount` INTEGER NULL,
    `dedupeKey` VARCHAR(64) NULL,
    `pinned` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notify_messages_orgId_groupId_createdAt_idx`(`orgId`, `groupId`, `createdAt`),
    INDEX `notify_messages_orgId_userId_createdAt_idx`(`orgId`, `userId`, `createdAt`),
    UNIQUE INDEX `notify_messages_orgId_dedupeKey_key`(`orgId`, `dedupeKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notify_room_prefs` (
    `orgId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `room` VARCHAR(40) NOT NULL,
    `lastReadAt` DATETIME(3) NULL,
    `pinned` BOOLEAN NOT NULL DEFAULT false,
    `muted` BOOLEAN NOT NULL DEFAULT false,

    PRIMARY KEY (`orgId`, `userId`, `room`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `notify_groups` ADD CONSTRAINT `notify_groups_orgId_fkey` FOREIGN KEY (`orgId`) REFERENCES `orgs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notify_messages` ADD CONSTRAINT `notify_messages_groupId_fkey` FOREIGN KEY (`groupId`) REFERENCES `notify_groups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

