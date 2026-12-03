import {
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateDocumentDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  filename?: string;

  /** `null` saca el documento de su expediente. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  workspaceId?: string | null;
}

export class UploadDocumentDto {
  @IsOptional()
  @IsUUID()
  workspaceId?: string;
}
