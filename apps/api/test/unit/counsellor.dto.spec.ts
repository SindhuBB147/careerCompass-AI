import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SendMessageDto } from '../../src/modules/counsellor/dto/counsellor.dto';

describe('SendMessageDto', () => {
  it('rejects whitespace-only questions', () => {
    const dto = plainToInstance(SendMessageDto, { content: '   ' });
    expect(validateSync(dto).some((error) => error.property === 'content')).toBe(true);
  });

  it('trims a valid question before sending it to the counselor', () => {
    const dto = plainToInstance(SendMessageDto, { content: '  Explain KCET.  ' });
    expect(validateSync(dto)).toHaveLength(0);
    expect(dto.content).toBe('Explain KCET.');
  });
});
