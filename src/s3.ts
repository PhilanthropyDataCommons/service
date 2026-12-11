import { isIPv4 } from 'node:net';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { S3, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { create } from 'content-disposition';
import { requireEnv } from 'require-env-variable';
import { ONE_DAY_IN_SECONDS } from './constants';
import type { PresignedPost } from '@aws-sdk/s3-presigned-post';

const {
	S3_ACCESS_KEY_ID,
	S3_ACCESS_SECRET,
	S3_ENDPOINT,
	S3_REGION,
	S3_BUCKET,
} = requireEnv(
	'S3_ACCESS_KEY_ID',
	'S3_ACCESS_SECRET',
	'S3_ENDPOINT',
	'S3_REGION',
	'S3_BUCKET',
);

const {
	env: { S3_FORCE_PATH_STYLE: forcePathStyleEnvSetting },
} = process;

const isSingleLabelHost = (hostname: string): boolean =>
	!hostname.includes('.');

export const endpointRequiresPathStyle = (endpoint: string): boolean => {
	const { hostname } = new URL(endpoint);
	return isSingleLabelHost(hostname) || isIPv4(hostname);
};

export const shouldForcePathStyle = (
	endpoint: string,
	setting: string | undefined,
): boolean => endpointRequiresPathStyle(endpoint) || setting === 'true';

const PRESIGNED_POST_EXPIRATION_SECONDS = 3600; // 1 hour
const PRESIGNED_DOWNLOAD_URL_EXPIRATION_SECONDS = ONE_DAY_IN_SECONDS;

const s3Clients: Record<string, S3> = {};

export const getS3Client = (overrides?: {
	endpoint?: string;
	region?: string;
}): S3 => {
	const endpoint = overrides?.endpoint ?? S3_ENDPOINT;
	const region = overrides?.region ?? S3_REGION;
	const clientKey = `${region} ${endpoint}`;
	s3Clients[clientKey] ??= new S3({
		forcePathStyle: shouldForcePathStyle(endpoint, forcePathStyleEnvSetting),
		endpoint,
		region,
		credentials: {
			accessKeyId: S3_ACCESS_KEY_ID,
			secretAccessKey: S3_ACCESS_SECRET,
		},
	});
	return s3Clients[clientKey];
};

export const generatePresignedPost = async (
	key: string,
	mimeType: string,
	size: number,
): Promise<PresignedPost> =>
	await createPresignedPost(getS3Client(), {
		Bucket: S3_BUCKET,
		Key: key,
		Expires: PRESIGNED_POST_EXPIRATION_SECONDS,
		Conditions: [
			['eq', '$Content-Type', mimeType],
			['content-length-range', size, size],
		],
	});

export const generatePresignedDownloadUrl = async (
	storageKey: string,
	fileName: string,
	bucketName?: string,
): Promise<string> => {
	const command = new GetObjectCommand({
		Bucket: bucketName ?? S3_BUCKET,
		Key: storageKey,
		ResponseContentDisposition: create(fileName),
	});

	const url = await getSignedUrl(getS3Client(), command, {
		expiresIn: PRESIGNED_DOWNLOAD_URL_EXPIRATION_SECONDS,
	});

	return url;
};
