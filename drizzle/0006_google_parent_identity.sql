CREATE TABLE `googleParentIdentities` (
	`userId` int NOT NULL,
	`subjectHash` varchar(64) NOT NULL,
	`linkedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `googleParentIdentities_userId` PRIMARY KEY(`userId`),
	CONSTRAINT `googleParentIdentities_subjectHash_unique` UNIQUE(`subjectHash`)
);
--> statement-breakpoint
ALTER TABLE `googleParentIdentities` ADD CONSTRAINT `googleParentIdentities_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;