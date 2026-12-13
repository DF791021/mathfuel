CREATE TABLE `shopOffers` (
	`id` varchar(36) NOT NULL,
	`roundId` varchar(36) NOT NULL,
	`variant` enum('blue','red') NOT NULL,
	`unitPriceCents` int NOT NULL,
	`unitCostCents` int NOT NULL,
	`startingStock` int NOT NULL,
	`createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `shopOffers_id` PRIMARY KEY(`id`),
	CONSTRAINT `shopOffers_roundId_unique` UNIQUE(`roundId`),
	CONSTRAINT `shopOffers_round_id_unique` UNIQUE(`roundId`,`id`)
);
--> statement-breakpoint
CREATE TABLE `shopRounds` (
	`id` varchar(36) NOT NULL,
	`ownerId` int NOT NULL,
	`activeKey` varchar(64),
	`startRequestId` varchar(36) NOT NULL,
	`modelVersion` int NOT NULL,
	`status` enum('in_progress','completed') NOT NULL DEFAULT 'in_progress',
	`revision` int NOT NULL DEFAULT 0,
	`createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`completedAt` timestamp(3),
	CONSTRAINT `shopRounds_id` PRIMARY KEY(`id`),
	CONSTRAINT `shopRounds_activeKey_unique` UNIQUE(`activeKey`),
	CONSTRAINT `shopRounds_owner_request_unique` UNIQUE(`ownerId`,`startRequestId`)
);
--> statement-breakpoint
CREATE TABLE `shopSaleLines` (
	`id` varchar(36) NOT NULL,
	`visitId` varchar(36) NOT NULL,
	`offerId` varchar(36) NOT NULL,
	`quantity` int NOT NULL,
	`unitPriceCents` int NOT NULL,
	`unitCostCents` int NOT NULL,
	`createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `shopSaleLines_id` PRIMARY KEY(`id`),
	CONSTRAINT `shopSaleLines_visitId_unique` UNIQUE(`visitId`)
);
--> statement-breakpoint
CREATE TABLE `shopVisits` (
	`id` varchar(36) NOT NULL,
	`roundId` varchar(36) NOT NULL,
	`offerId` varchar(36) NOT NULL,
	`actionId` varchar(36) NOT NULL,
	`visitorNumber` int NOT NULL,
	`budgetCents` int NOT NULL,
	`preferredVariant` enum('blue','red','any') NOT NULL,
	`requestedQuantity` int NOT NULL,
	`outcome` enum('bought','preference','budget','stock') NOT NULL,
	`reason` varchar(255) NOT NULL,
	`createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `shopVisits_id` PRIMARY KEY(`id`),
	CONSTRAINT `shopVisits_round_number_unique` UNIQUE(`roundId`,`visitorNumber`),
	CONSTRAINT `shopVisits_round_action_unique` UNIQUE(`roundId`,`actionId`),
	CONSTRAINT `shopVisits_id_offer_unique` UNIQUE(`id`,`offerId`)
);
--> statement-breakpoint
ALTER TABLE `shopOffers` ADD CONSTRAINT `shopOffers_roundId_shopRounds_id_fk` FOREIGN KEY (`roundId`) REFERENCES `shopRounds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shopRounds` ADD CONSTRAINT `shopRounds_ownerId_users_id_fk` FOREIGN KEY (`ownerId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shopSaleLines` ADD CONSTRAINT `shopSaleLines_visit_offer_fk` FOREIGN KEY (`visitId`,`offerId`) REFERENCES `shopVisits`(`id`,`offerId`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shopVisits` ADD CONSTRAINT `shopVisits_round_offer_fk` FOREIGN KEY (`roundId`,`offerId`) REFERENCES `shopOffers`(`roundId`,`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `shopRounds_owner_created_idx` ON `shopRounds` (`ownerId`,`createdAt`);