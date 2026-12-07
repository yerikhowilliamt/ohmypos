import { v2 as cloudinary } from 'cloudinary';
import { runWithTenant } from '../../common/prisma/tenant-context';
import { BusinessLogoService } from './business-logo.service';

jest.mock('cloudinary', () => ({
  v2: { config: jest.fn(), uploader: { upload_stream: jest.fn() } },
}));

describe('BusinessLogoService', () => {
  const uploadStream = cloudinary.uploader.upload_stream as jest.Mock;
  const file = { buffer: Buffer.from('png') } as Express.Multer.File;

  beforeEach(() => {
    uploadStream.mockReset();
    uploadStream.mockImplementation(
      (_options: unknown, callback: (e: unknown, r: unknown) => void) => ({
        end: () =>
          callback(undefined, { secure_url: 'https://cdn.test/logo.png' }),
      }),
    );
  });

  it('names the logo after the tenant, so tenants never overwrite each other', async () => {
    await runWithTenant('tenant-a', () =>
      new BusinessLogoService().upload(file),
    );

    expect(uploadStream).toHaveBeenCalledWith(
      expect.objectContaining({ public_id: 'logo_tenant-a' }),
      expect.any(Function),
    );
  });

  it('refuses to upload outside a tenant scope instead of falling back to a shared name', async () => {
    await expect(new BusinessLogoService().upload(file)).rejects.toThrow(
      /no tenant in scope/,
    );
    expect(uploadStream).not.toHaveBeenCalled();
  });
});
